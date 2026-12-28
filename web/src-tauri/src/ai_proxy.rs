use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;

#[derive(Debug, Deserialize)]
pub struct AiHttpRequest {
    pub url: String,
    pub method: String,
    #[serde(rename = "apiKey")]
    pub api_key: String,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AiHttpResponse {
    pub status: u16,
    #[serde(rename = "contentType")]
    pub content_type: Option<String>,
    pub body: String,
}

fn request_method(method: &str) -> Result<reqwest::Method, String> {
    match method.trim().to_ascii_uppercase().as_str() {
        "GET" => Ok(reqwest::Method::GET),
        "POST" => Ok(reqwest::Method::POST),
        other => Err(format!("AI HTTP method is not allowed: {}", other)),
    }
}

/// Native adapter for user-selected OpenAI-compatible AI providers.
///
/// The renderer may select the destination, but this command accepts only
/// HTTP(S) URLs, rejects embedded URL credentials, and supports only the GET
/// and POST operations used by the provider adapter. The API key is kept in
/// the IPC argument and is never logged or persisted by this layer.
async fn send_request(request: AiHttpRequest) -> Result<reqwest::Response, String> {
    let url = reqwest::Url::parse(request.url.trim())
        .map_err(|error| format!("invalid AI endpoint URL: {}", error))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("AI endpoint URL must use http or https".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("AI endpoint URL must not contain embedded credentials".to_string());
    }

    let method = request_method(&request.method)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| format!("failed to create AI HTTP client: {}", error))?;
    let mut builder = client.request(method, url);

    if !request.api_key.trim().is_empty() {
        builder = builder.header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {}", request.api_key.trim()),
        );
    }
    if let Some(body) = request.body {
        builder = builder
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body);
    }

    builder
        .send()
        .await
        .map_err(|error| format!("AI HTTP request failed: {}", error))
}

fn content_type(response: &reqwest::Response) -> Option<String> {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(ToOwned::to_owned)
}

#[tauri::command]
pub async fn ai_http_request(request: AiHttpRequest) -> Result<AiHttpResponse, String> {
    let response = send_request(request).await?;
    let status = response.status().as_u16();
    let content_type = content_type(&response);
    let body = response
        .text()
        .await
        .map_err(|error| format!("failed to read AI HTTP response: {}", error))?;

    Ok(AiHttpResponse {
        status,
        content_type,
        body,
    })
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AiHttpEvent {
    Headers {
        status: u16,
        #[serde(rename = "contentType")]
        content_type: Option<String>,
    },
    Chunk {
        bytes: Vec<u8>,
    },
    End,
}

/// Forward bytes, not strings: an HTTP chunk may end halfway through a
/// Chinese character. The WebView shares the browser's SSE decoder.
#[tauri::command]
pub async fn ai_http_stream(
    request: AiHttpRequest,
    on_event: Channel<AiHttpEvent>,
) -> Result<(), String> {
    let mut response = send_request(request).await?;
    let send = |event| on_event.send(event).map_err(|error| error.to_string());
    send(AiHttpEvent::Headers {
        status: response.status().as_u16(),
        content_type: content_type(&response),
    })?;
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|error| format!("failed to read AI HTTP stream: {}", error))?
    {
        send(AiHttpEvent::Chunk {
            bytes: bytes.to_vec(),
        })?;
    }
    // The invoke promise can settle before the last large channel message.
    // Keep the end marker on the same ordered channel as the body.
    send(AiHttpEvent::End)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use tauri::ipc::InvokeResponseBody;

    #[test]
    fn delivers_first_bytes_while_the_server_is_still_writing() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/chat/completions", server.local_addr().unwrap());
        let (ack, wait) = mpsc::channel();
        let writer = std::thread::spawn(move || {
            let (mut socket, _) = server.accept().unwrap();
            let mut buffer = [0; 2048];
            assert!(socket.read(&mut buffer).unwrap() > 0);
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: first\n\n").unwrap();
            wait.recv_timeout(Duration::from_secs(5)).unwrap();
            socket.write_all(b"data: [DONE]\n\n").unwrap();
        });
        let (sent, received) = mpsc::channel();
        let events = Channel::new(move |body| {
            let InvokeResponseBody::Json(json) = body else {
                panic!("expected a JSON channel event");
            };
            let value: serde_json::Value = serde_json::from_str(&json).unwrap();
            if value["kind"] == "chunk" {
                let _ = ack.send(());
            }
            sent.send(value).unwrap();
            Ok(())
        });
        let request = AiHttpRequest {
            url,
            method: "POST".into(),
            api_key: String::new(),
            body: None,
        };
        tauri::async_runtime::block_on(ai_http_stream(request, events)).unwrap();
        writer.join().unwrap();
        let events: Vec<_> = received.try_iter().collect();
        assert_eq!(events[0]["contentType"], "text/event-stream");
        assert_eq!(events.last().unwrap()["kind"], "end");
        let bytes: Vec<u8> = events
            .iter()
            .filter(|e| e["kind"] == "chunk")
            .flat_map(|e| serde_json::from_value::<Vec<u8>>(e["bytes"].clone()).unwrap())
            .collect();
        assert_eq!(bytes, b"data: first\n\ndata: [DONE]\n\n");
    }
}

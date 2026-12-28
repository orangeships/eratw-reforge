import { useRef, useState, type ReactNode } from "react";

/** The caller keys this group to the displayed session/beat. A failed
 * request leaves the player's draft and the original options intact. */
export default function StoryReplyMenu({ children, onReply, pending, speaker, premise, startTable, inConversation, onPass, initial = "" }: {
  children: ReactNode | ((attempt: (text: string, select?: () => Promise<boolean>) => void) => ReactNode);
  onReply?: (text: string) => Promise<boolean>;
  pending?: boolean;
  speaker?: string;
  premise?: boolean;
  startTable?: (draft: string) => void;
  inConversation?: boolean;
  onPass?: () => void;
  initial?: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);
  const send = async (input = draft, select?: () => Promise<boolean>) => {
    const text = input.trim();
    if (!onReply || !text || pending || submitting.current) return;
    submitting.current = true;
    setFailed(false);
    setSending(true);
    try {
      if (await (select ? select() : onReply(text))) setDraft("");
      else setFailed(true);
    } catch { setFailed(true); }
    finally { submitting.current = false; setSending(false); }
  };
  const options = typeof children === "function" ? children(send) : children;
  if (!onReply && !pending) return <>{options}</>;
  return <fieldset className="story-replies" disabled={sending || pending} aria-label={premise ? "故事方向" : "你的回应"}>
    {options}
    {onReply && <div className="story-replies__write">
      {startTable && <button type="button" onClick={() => startTable(draft)}>{inConversation ? "行动" : "跑团"}</button>}
      <input aria-label={premise ? "自己的故事开头" : "自己回应"} autoComplete="off" maxLength={200}
        placeholder={premise ? "想看别的故事？写下自己的开头…" : inConversation ? "说话或行动…" : speaker ? `对${speaker}说点什么，或写下动作…` : "写下你想说的话或想试的做法…"}
        value={draft} onChange={event => { setDraft(event.target.value); setFailed(false); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
            event.preventDefault();
            void send();
          }
        }} />
      {onPass && !draft.trim()
        ? <button type="button" onClick={onPass} title="不作回应，结束这段对话">略过</button>
        : <button type="button" disabled={!draft.trim()} onClick={() => void send()}>{premise ? "重新构思" : "回应"}</button>}
    </div>}
    {(sending || failed) && <small role="status">{sending ? (premise ? "正在构思…" : "等待回应…") : "这次没能接上。可以重试，或改选上面的回应。"}</small>}
  </fieldset>;
}

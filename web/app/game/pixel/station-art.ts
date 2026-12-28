import { pixelEllipse } from "./primitives.js";
import { bugDefFor } from "../../../../modernization/runtime/state/bug-catching.js";
import { bugArchetype } from "../../../../modernization/runtime/state/bug-sprite.js";
const wave = Math.sin, round = Math.round, K = "#080808", Y = "#ffcf70";
function noise(i: number) {
    const v = wave(i * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
}
function brush(g: CanvasRenderingContext2D) {
    return (x: number, y: number, w: number, h: number, color: string) => {
        g.fillStyle = color;
        g.fillRect(round(x), round(y), round(w), round(h));
    };
}
export function drawMeal(g: CanvasRenderingContext2D, method: string, name: string, cold: boolean, fire: number, t: number, burn: number) {
    const id = method === "rice" ? 0 : method === "fish" ? 1 : method === "soup" ? 2 : method === "egg" ? 3 : 4;
    const rect = brush(g), hot = fire > 0 && !cold;
    const ellipse = (x: number, y: number, w: number, h: number, c: string) => pixelEllipse(g, x, y, w, h, c, true);
    function path(points: number[][], c: string, line = 0) {
        g.beginPath();
        for (const [x, y] of points)
            g.lineTo(x, y);
        if (line) {
            g.strokeStyle = c;
            g.lineWidth = line;
            g.stroke();
        }
        else {
            g.fillStyle = c;
            g.fill();
        }
    }
    g.clearRect(0, 0, 420, 260);
    g.save();
    g.translate(197, 137);
    g.scale(1.24, 1.24);
    if (hot) {
        for (let j = 0; j < 5; j++)
            ellipse(0, 52 - j * 3, 107, 24, j % 2 ? "#62392c" : "#41252a");
        for (let i = 0; i < 35; i++) {
            const x = -87 + i * 5, h = (26 + 10 * wave(i * 3 + t * 9) + 10 * noise(i)) * (.56 + fire * .26);
            for (let j = 0; j < h; j += 2)
                rect(x + wave(j * .22 + t * 8) * 2, 53 - j, 7 - 6 * j / h, 3, j / h > .68 ? "#f15220" : j / h > .33 ? "#ff9a26" : "#ffeb85");
        }
    }
    else
        ellipse(0, 11, 104, 37, "#544333");
    if (hot) {
        path([[55, 2], [143, -46], [148, -39], [68, 14]], '#29191b');
        path([[62, 2], [143, -44], [148, -38], [72, 11]], '#914627');
        path([[65, 4], [141, -42]], '#ffc070', 2);
        ellipse(0, 14, 89, 36, '#3e2825');
        ellipse(0, 9, 95, 36, '#b45b36');
        ellipse(0, 4, 97, 37, '#322b32');
    }
    ellipse(0, 0, 97, 37, hot ? '#9b8080' : '#b0e2d5');
    ellipse(0, -2, 93, 34, hot ? '#24222b' : '#406770');
    ellipse(0, 0, 88, 31, id === 2 ? '#9c4a1f' : hot ? '#473632' : '#efdbb6');
    if (id === 0 || id === 2) {
        ellipse(0, -5, 76, 27, id === 2 ? '#dd8a32' : '#c06c35');
        for (let i = 1; i < 440; i++) {
            let a = i * 5.17, r = Math.sqrt(noise(i)), cx = Math.cos(a) * r * 73, cy = wave(a) * r * 26 - 5 - (id === 0 ? 10 * (1 - r) : 0);
            let colors = id === 2 ? ['#ffb24b', '#e46a26', '#fece76', '#b85e34'] : ['#ffe583', '#ffc34a', '#fff1a7', '#e7952e', '#ffd456'];
            rect(cx, cy, 2 + i % 4, 2 + i % 2, i % 10 === 1 ? '#57ad50' : i % 11 === 1 ? '#e85127' : colors[i % colors.length]);
        }
    }
    if (id === 0 && /蛋|炒/.test(name)) {
        for (let i = 0; i < 7; i++)
            ellipse(14 * Math.cos(i * 1.04), -17 + wave(i * 1.04) * 9, 15, 10, '#fff4ce');
        ellipse(0, -22, 13, 9, '#ef8420');
        ellipse(0, -24, 12, 7, '#ffb719');
        ellipse(-4, -27, 4, 2, '#fff299');
    }
    if (id === 1) {
        g.rotate(-.14);
        path([[39, -2], [74, -19], [69, 0], [76, 18]], '#db7037');
        ellipse(-6, -2, 64, 19, '#a7522c');
        ellipse(-7, -6, 63, 16, '#ffad4f');
        ellipse(-7, -10, 62, 11, '#926247');
        for (let i = -22; i <= 38; i += 16) {
            path([[i, -16], [i - 8, 3]], '#642d1c', 5);
            path([[i + 2, -16], [i - 5, 1]], '#ffd68e', 2);
        }
        ellipse(-53, -9, 6, 5, '#fff2c7');
        ellipse(-54, -9, 3, 3, K);
    }
    if (id === 3) {
        for (let i = 3; i >= 0; i--) {
            let x = i * 29 - 45;
            rect(x - 16, -23, 29, 37, '#a65a1e');
            rect(x - 15, -22, 27, 32, '#ffc441');
            rect(x - 13, -22, 23, 24, '#ffe487');
            rect(x - 13, -18, 22, 4, '#d68020');
            rect(x - 8, -10, 14, 3, '#efa42b');
            rect(x - 15, -22, 27, 4, '#fff2a6');
        }
    }
    if (id === 2 && /菌|菇/.test(name)) {
        for (let i = 0; i < 6; i++) {
            let x = wave(i * 9) * 55, y = wave(i * 2) * 11 - 9;
            rect(x - 3, y, 6, 11, '#ffdf9a');
            ellipse(x, y, 11, 6, '#793c22');
            rect(x - 6, y - 2, 12, 2, '#c68a56');
            rect(x - 1, y - 5, 2, 7, '#ebb580');
        }
    }
    if (method === "roll" && /飯団|饭团/.test(name)) {
        for (const x of [-36, 35]) {
            for (let j = 0; j < 52; j++) {
                const half = Math.min(30, 6 + Math.floor(j * .61), 26 + (51 - j));
                rect(x - half, j - 41, half * 2, 1, j > 44 ? "#cbb995" : j > 37 ? "#f2deb4" : "#fff7df");
            }
            for (let i = 0; i < 80; i++) {
                const y = noise(i + x) * 44;
                rect(x + (noise(i + 80) - .5) * (8 + y), y - 38, 2, 2, "#ecdcbe");
            }
            rect(x - 13, -16, 26, 29, "#17292c");
            for (let j = -11; j < 12; j += 4) rect(x + j, -14, 2, 25, "#30413c");
            ellipse(x, -25, 5, 4, "#c6443c");
            rect(x - 2, -27, 3, 2, "#ff8968");
        }
    } else if (method === "roll")
        for (let i = -2; i <= 2; i++) {
            const x = i * 29;
            rect(x - 12, -15, 26, 27, "#182826");
            ellipse(x, 10, 13, 6, "#192925");
            ellipse(x, -15, 13, 8, "#344436");
            ellipse(x, -15, 11, 6, "#fff3d8");
            ellipse(x, -15, 5, 3, "#fa8351");
            rect(x - 4, -15, 3, 4, "#8ac976");
        }
    if (method === "salad")
        for (let i = 0; i < 66; i++) {
            const x = noise(i) * 116 - 58, y = noise(i + 44) * 35 - 28;
            ellipse(x, y, 10, 6, ["#588b41", "#c5dc63", "#89b842", "#e85539", "#ffce56"][i % 5]);
            rect(x - 5, y - 3, 6, 2, "#f7e6a7");
        }
    if (method === "drink") {
        rect(-21, -55, 42, 62, "#9cd7d1");
        rect(-18, -52, 36, 56, "#dc9658");
        ellipse(0, 5, 21, 8, "#a8e3e5");
        ellipse(0, -55, 21, 8, "#ffe8be");
        rect(7, -76, 4, 23, "#f98351");
    }
    if (method === "sweet" || method === "bread") {
        const color = method === "bread" ? "#cc752e" : "#d97082";
        for (let i = 0; i < 3; i++) {
            let y = -i * 14;
            rect(-44, y - 12, 88, 12, color);
            ellipse(0, y, 44, 10, color);
            ellipse(0, y - 12, 44, 10, "#ffe6ac");
        }
        for (let i = -2; i < 3; i++) {
            ellipse(i * 14, -45, 7, 6, method === "bread" ? "#fff1c5" : "#e4444a");
            rect(i * 14 - 3, -49, 3, 2, "#fff4d8");
        }
    }
    if (method === "noodle") {
        ellipse(0, -5, 78, 27, "#c36931");
        for (let i = 0; i < 16; i++)
            for (let j = -55; j < 55; j++)
                rect(j, Math.sin(j / 7 + i) * 4 + i * 2 - 23, 2, 2, i % 2 ? "#fdc363" : "#ffeda3");
        ellipse(32, -14, 13, 9, "#fff6cf");
        ellipse(32, -14, 7, 5, "#f39631");
    }
    if (method === "grill" || method === "pan") {
        for (let i = 0; i < 15; i++) {
            let x = noise(i + 4) * 109 - 55, y = noise(i + 12) * 28 - 19;
            ellipse(x, y, 15, 10, "#713923");
            ellipse(x, y - 4, 15, 9, i % 2 ? "#bd592b" : "#ec953f");
            rect(x - 7, y - 10, 12, 2, "#ffd296");
            rect(x + 3, y - 8, 3, 10, "#914521");
        }
    }
    if (!cold && method !== "sweet" && method !== "bread")
        for (let i = 0; i < 26; i++) {
            rect(noise(i + 204) * 125 - 62, noise(i + 512) * 31 - 19, 3, 2, i % 3 ? '#7bb93e' : '#37723f');
        }
    if (!cold && burn > 0)
        for (let i = 0; i < burn * 2; i++)
            rect(noise(i) * 114 - 60, noise(i + 60) * 33 - 18, 4, 3, '#673114');
    if (!cold)
        for (let j = 0; j < 4; j++)
            for (let i = 0; i < 12; i++) {
                let a = (i / 12 + t * .33 + j * .25) % 1;
                g.globalAlpha = (1 - a) * .7;
                rect(-51 + j * 32 + wave(a * 8 + j) * 5, -31 - a * 44, 1 + j % 2, 4, '#fbeacc');
            }
    g.restore();
}
export function drawDuelist(g: CanvasRenderingContext2D, num: number, name: string, x: number, y: number, size: number, col: string, flip: boolean, t: number) {
    const rect = brush(g);
    g.save();
    g.translate(round(x), round(y));
    g.scale(flip ? -size : size, size);
    const species = bugDefFor(num);
    const family = species ? bugArchetype(species) : "通用";
    const mantis = /螳/.test(name) && family === "通用";
    const wing = /蜂|蝇|蚊|萤/.test(name) || family === "蝉";
    const shell = mantis ? '#94df6c' : /蜂/.test(name) ? Y : /瓢虫/.test(name) ? "#ff684f"
        : /金龟|黄金/.test(name) ? "#ffc456" : /青|绿|碧/.test(name) ? "#42d5b3"
        : [col, "#ffa64e", "#7ed9ee", "#eb779e", "#c798ff", "#a8da59", "#ff775d"][num % 7]!;
    const dark = '#181729', ink = '#48405e', glint = '#fff1ce';
    function line(color: string, r: number, ...pts: number[][]) {
        for (let i = 1; i < pts.length; i++) {
            let [a, b] = pts[i - 1], [c, d] = pts[i], n = Math.max(Math.abs(c - a), Math.abs(b - d), 1);
            for (let k = 0; k <= n; k++)
                rect(a + (c - a) * k / n - r, b + (d - b) * k / n - r, 2 * r + 1, 2 * r + 1, color);
        }
    }
    function egg(x: number, y: number, w: number, h: number, color: string) {
        for (let i = -h; i <= h; i++) {
            let l = round(w * Math.sqrt(1 - i * i / h / h));
            rect(x - l, y + i, l * 2 + 1, 1, color);
        }
    }
    const angle = round(wave(t * Math.PI * 2));
    const eye = (a: number, b: number) => {
        egg(a,b,3,3,dark);
        egg(a,b,2,2,glint);
        rect(a,b-1,2,3,K);
        rect(a,b-1,1,1,"white");
    };
    const plate = (a: number,b: number,w: number,h: number,c = shell) => {
        egg(a,b,w+1,h+1,dark);
        egg(a,b,w,h,ink);
        egg(a-1,b-1,w-1,h-1,c);
        rect(a-round(w/2),b-h+1,Math.max(1,round(w/2)),1,glint);
    };
    // Work in a common pixel grid, with the front of every animal facing right.
    if (family === "蝶") {
        const color = /粉蝶|白蝶/.test(name) ? "#fff3bf" : shell;
        for (const offset of [8, -4]) {
            const top = -16 + angle * 2 + (offset > 0 ? 2 : 0);
            line(dark,1,[1,4],[offset-12,top+1],[offset-17,top]);
            egg(offset-7,-5,8,9-angle,dark);
            egg(offset-12,top+5,7,6,dark);
            egg(offset-11,3,7,6,dark);
            egg(offset-7,-5,6,7-angle,color);
            egg(offset-12,top+5,5,4,color);
            egg(offset-11,3,5,4,color);
            line(ink,0,[offset-2,2],[offset-13,top+3]);
            line(ink,0,[offset-3,2],[offset-15,0]);
            egg(offset-11,3,3,3,ink);
            egg(offset-11,3,1,1,Y);
            for(let i=0;i<3;i++) rect(offset-17+i*3,top+1-i%2,2,1,glint);
        }
        line(dark,2,[-9,9],[5,2]);
        line(glint,0,[-7,8],[5,1]);
        for (const dx of [0,6]) line(shell,0,[6,1],[8+dx,-5],[11+dx,-6]);
        eye(7,1);
        line(ink,0,[9,3],[13,7],[16,6],[16,4]);
    } else if (family === "蜻") {
        for(let i=0;i<8;i++) plate(-20+i*3,1+round(i/3),2,2);
        for (const d of [-1,1]) {
            line("#89c8cc",2,[4,1],[4+d*13,-9+angle]);
            line(glint,0,[4,0],[4+d*14,-11+angle]);
            line("#7aa2c8",1,[4,3],[4+d*15,8-angle]);
        }
        plate(5,3,6,4);
        eye(12,1);
    } else if (["多脚","蠕","軟体","幼体","螺"].includes(family) && !/蛛/.test(name)) {
        for(let i=0;i<9;i++) {
            const x = -18+i*4, y = round(5+3*wave(i*.75+t*6));
            if (family === "多脚" || family === "幼体") line(Y,0,[x,y],[x-2,y+4],[x-4,12]);
            plate(x,y,4,4);
        }
        if (family === "螺") {
            plate(-5,-3,10,10,"#e2894c");
            line(ink,0,[-4,4],[-10,0],[-10,-6],[-5,-9],[0,-7],[0,-2],[-5,0],[-6,-4],[-4,-4]);
        }
        line(shell,0,[14,3],[17,-5],[20,-7]);
        eye(15,2);
    } else if (family === "青蛙" || family === "爬虫類" || /螈|山椒鱼/.test(name)) {
        if (family !== "青蛙") line(shell,1,[-9,5],[-18,7],[-22,3],[-20,0]);
        plate(-4,1,11,7,/龟/.test(name) ? "#9dc971" : shell);
        plate(-11,5,6,5);
        line(shell,1,[-12,6],[-6,11],[-1,11]);
        line(shell,1,[4,4],[7,11],[12,11]);
        plate(8,-2,9,6);
        egg(11,1,6,2,glint);
        line(dark,0,[10,0],[17,-1]);
        eye(10,-6);
    } else if (family === "蛛" || /蛛/.test(name) || family === "蝎" || family === "甲殻類") {
        for(const d of [-1,1]) for(let j=0;j<4;j++) {
            const k=7+j*3;
            line(shell,0,[0,6],[d*k,j-4+angle],[d*(k+3),12-j%2]);
        }
        if (family === "蝎") {
            for (const [x,y] of [[-9,1],[-15,-2],[-17,-7],[-14,-12],[-9,-13]]) plate(x,y,3,3);
            line(Y,1,[-7,-13],[-4,-9]);
        }
        plate(-5,0,9,7);
        plate(6,4,6,5);
        eye(8,2);
        if(!/蛛/.test(name)) for(const x of [13,18]) {
            line(shell,1,[8,8],[x,5],[x,-2]);
            line(shell,1,[x-3,-7+angle],[x,-2],[x+3,-7-angle]);
        }
    } else if (family === "機械") {
        rect(-13,-6,27,14,ink);
        rect(-11,-7,23,11,shell);
        rect(-5,-5,18,7,dark);
        rect(-2,-3,13,2,glint);
        for(const x of [-9,0,9]) plate(x,8,4,4);
        line(glint,0,[1,-7],[5,-12],[8,-12]);
        egg(8,-12,2,2,shell);
    } else {
        for (let i = 0; i < 3; i++) {
            const k = (i - 1) * 8;
            line(ink, 1, [k, 4], [k * 1.6, 3], [k * 2, 11], [k * 2 + 3, 11]);
        }
        if (mantis) {
            line(shell, 2, [-17, 6], [-8, 5], [1, 2], [8, -9]);
            egg(-9, 4, 9, 2, '#629357');
            line(shell, 1, [5, -4], [13, 1], [17, -5 + angle], [16, 3]);
            line('#c8e77f', 1, [6, -5], [10, 2], [14, -3 + angle], [13, 4]);
            egg(9, -9, 5, 3, shell);
            egg(12, -10, 2, 2, glint);
            rect(13, -11, 1, 3, K);
            line(shell, 0, [9, -11], [12, -14], [18, -15]);
            line(shell, 0, [6, -10], [3, -14], [0, -14]);
        }
        else {
            if (wing) {
                egg(-9, -7, 7, 6 + angle, '#97beca');
                egg(-10, -8, 5, 4, '#384f6a');
                egg(0, -8, 5, 5 - angle, '#a6dcec');
                egg(1, -8, 3, 3, ink);
            }
            if(family === "蝗虫") {
                line(shell,1,[-15,11],[-9,-10],[3,4]);
                line(glint,0,[-11,-6],[-9,-11],[2,2]);
            }
            plate(-5,0,11,/瓢虫/.test(name) ? 9 : 7);
            if (/瓢虫|天牛/.test(name)) {
                for (const [x,y] of [[-12,-1],[-5,-4],[-3,1]]) egg(x,y,2,2,dark);
            } else if (family === "甲虫" || family === "兜虫" || family === "锹形虫") {
                line(ink,0,[-16,1],[-8,-1],[4,-1]);
                plate(4,0,5,5);
            }
            if (wing)
                for (let i = 0; i < 3; i++)
                    line(dark, 1, [-12 + i * 5, -3], [-10 + i * 5, 4]);
            line(glint, 0, [-12, -3], [-9, -5], [-5, -5]);
            egg(7, 0, 6, 5, dark);
            egg(8, -1, 5, 4, ink);
            egg(10, -2, 2, 2, glint);
            rect(10, -3, 2, 3, K);
            if (family === "兜虫" || /锹|独角|大角金龟/.test(name)) {
                if (/锹/.test(name)) {
                    line(shell, 1, [11, -1], [16, -7], [15, -11]);
                    line(shell, 1, [12, 2], [20, 0], [21, -5]);
                }
                else {
                    line(shell, 1, [9, -5], [17, -6], [21, -12]);
                    line(shell, 1, [16, -6], [16, -10]);
                    line(glint, 0, [12, -7], [17, -7], [20, -12]);
                }
            }
            else
                line(shell, 0, [10, -4], [15, -7], [18, -7]);
        }
        for (let i = 0; i < 3; i++) {
            const a = (i - 1) * 7;
            line(ink, 1, [a - 2, 4], [a * 1.6 - 2, 7], [a * 2 - 2, 13], [a * 2 - 5, 13]);
            line(shell, 0, [a - 2, 4], [a * 1.6 - 2, 7], [a * 2 - 2, 12]);
        }
    }
    g.restore();
}

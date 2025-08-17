const Fastify = require("fastify");
const cors = require("@fastify/cors");
const WebSocket = require("ws");

const TOKEN = "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJnZW5kZXIiOjAsImNhblZpZXdTdGF0IjpmYWxzZSwiZGlzcGxheU5hbWUiOiJ0cmFudGhhbmhiaW5ocG0iLCJib3QiOjAsImlzTWVyY2hhbnQiOmZhbHNlLCJ2ZXJpZmllZEJhbmtBY2NvdW50Ijp0cnVlLCJwbGF5RXZlbnRMb2JieSI6ZmFsc2UsImN1c3RvbWVySWQiOjI0MzE2NTExMSwiYWZmSWQiOiJkZWZhdWx0IiwiYmFubmVkIjpmYWxzZSwiYnJhbmQiOiJzdW4ud2luIiwidGltZXN0YW1wIjoxNzU1MTU4MjExMzAyLCJsb2NrR2FtZXMiOltdLCJhbW91bnQiOjAsImxvY2tDaGF0IjpmYWxzZSwicGhvbmVWZXJpZmllZCI6ZmFsc2UsImlwQWRkcmVzcyI6IjExNi4xMTAuNDMuNDkiLCJtdXRlIjpmYWxzZSwiYXZhdGFyIjoiaHR0cHM6Ly9pbWFnZXMuc3dpbnNob3AubmV0L2ltYWdlcy9hdmF0YXIvYXZhdGFyXzAyLnBuZyIsInBsYXRmb3JtSWQiOjIsInVzZXJJZCI6IjVlMjIyNjBhLTkxMDktNDZmOC05ZTE1LTk1ZjE4ZjJjMWI0ZiIsInJlZ1RpbWUiOjE3NDYwODU3ODQ0NTcsInBob25lIjoiIiwiZGVwb3NpdCI6dHJ1ZSwidXNlcm5hbWUiOiJTQ190aGFuaGJpbmhzYiJ9.ee5OK0q-8DvxP5aI-s8H1Jv-msP6jHWm851N6Gjd5Yo";

const fastify = Fastify({ logger: false });
const PORT = process.env.PORT || 3001;

let rikResults = [];
let rikCurrentSession = null;
let rikWS = null;
let rikIntervalCmd = null;

// 📦 Giải mã tin nhắn nhị phân từ WS
function decodeBinaryMessage(buffer) {
  try {
    const str = buffer.toString();
    if (str.startsWith("[")) return JSON.parse(str);
    let position = 0, result = [];
    while (position < buffer.length) {
      const type = buffer.readUInt8(position++);
      if (type === 1) {
        const len = buffer.readUInt16BE(position); position += 2;
        result.push(buffer.toString('utf8', position, position + len));
        position += len;
      } else if (type === 2) {
        result.push(buffer.readInt32BE(position)); position += 4;
      } else if (type === 3 || type === 4) {
        const len = buffer.readUInt16BE(position); position += 2;
        result.push(JSON.parse(buffer.toString('utf8', position, position + len)));
        position += len;
      } else {
        console.warn("Unknown binary type:", type); break;
      }
    }
    return result.length === 1 ? result[0] : result;
  } catch (e) {
    console.error("Binary decode error:", e);
    return null;
  }
}

// ⚖️ Hàm xác định Tài / Xỉu
function getTX(d1, d2, d3) {
  return d1 + d2 + d3 >= 11 ? "Tài" : "Xỉu";
}

// ⏱️ Gửi lệnh yêu cầu kết quả
function sendRikCmd1005() {
  if (rikWS?.readyState === WebSocket.OPEN) {
    rikWS.send(JSON.stringify([6, "MiniGame", "taixiuPlugin", { cmd: 1005 }]));
  }
}

// 🔌 Kết nối WebSocket
function connectRikWebSocket() {
  console.log("🔌 Connecting to SunWin WebSocket...");
  rikWS = new WebSocket(`wss://websocket.azhkthg1.net/websocket?token=${TOKEN}`);

  rikWS.on("open", () => {
    const authPayload = [
      1,
      "MiniGame",
      "SC_thanhbinhsb",
      "thanhbinhsb",
      {
        info: JSON.stringify({
          ipAddress: "116.110.43.49",
          wsToken: TOKEN,
          locale: "vi",
          userId: "5e22260a-9109-46f8-9e15-95f18f2c1b4f",
          username: "SC_thanhbinhsb",
          timestamp: 1755158211302,
          refreshToken: "043f339a309f4f3bbc3e4473232b2b73.cd48f2f637bb498caf35d38375841bde",
          avatar: "https://images.swinshop.net/images/avatar/avatar_02.png",
          platformId: 2
        }),
        signature: "3A5AF91C1519123EF93A60CACC0FA9E5C295194C338FF3CD47981C8172D2F692C4852042F179F3A39DDC658827EEAD99905A012FDC1AD4A564D18FDA3433C2657C0E546B978008D39A9BA3F0DF86785824532305AFBD73DE565692F04A6F40CE98AF2471C27061C227C93088BA63C2B3BFF7CE4D9B9DBFE933E769A07C7D6136",
        pid: 5,
        subi: true
      }
    ];
    rikWS.send(JSON.stringify(authPayload));
    clearInterval(rikIntervalCmd);
    rikIntervalCmd = setInterval(sendRikCmd1005, 5000);
  });

  rikWS.on("message", (data) => {
    try {
      const json = typeof data === 'string' ? JSON.parse(data) : decodeBinaryMessage(data);
      if (!json) return;

      // 🎲 Kết quả phiên mới
      if (Array.isArray(json) && json[3]?.res?.d1) {
        const res = json[3].res;
        if (!rikCurrentSession || res.sid > rikCurrentSession) {
          rikCurrentSession = res.sid;
          rikResults.unshift({ sid: res.sid, d1: res.d1, d2: res.d2, d3: res.d3, timestamp: Date.now() });
          if (rikResults.length > 100) rikResults.pop();
          console.log(`📥 Phiên mới ${res.sid} → ${getTX(res.d1, res.d2, res.d3)}`);
          setTimeout(() => { rikWS?.close(); connectRikWebSocket(); }, 1000);
        }
      } 
      // 📦 Lịch sử
      else if (Array.isArray(json) && json[1]?.htr) {
        rikResults = json[1].htr.map(i => ({
          sid: i.sid, d1: i.d1, d2: i.d2, d3: i.d3, timestamp: Date.now()
        })).sort((a, b) => b.sid - a.sid).slice(0, 100);
        console.log("📦 Đã tải lịch sử các phiên gần nhất.");
      }
    } catch (e) {
      console.error("❌ Parse error:", e.message);
    }
  });

  rikWS.on("close", () => {
    console.log("🔌 WebSocket disconnected. Reconnecting...");
    setTimeout(connectRikWebSocket, 5000);
  });

  rikWS.on("error", (err) => {
    console.error("🔌 WebSocket error:", err.message);
    rikWS.close();
  });
}

// 🚀 Khởi động
connectRikWebSocket();
fastify.register(cors);

// ✅ API 1 phiên mới nhất
fastify.get("/api/taixiu/sunwin", async () => {
  const current = rikResults.find(r => r.d1 && r.d2 && r.d3);
  if (!current) return { message: "Không có dữ liệu." };

  const sum = current.d1 + current.d2 + current.d3;
  return {
    phien: current.sid,
    xuc_xac_1: current.d1,
    xuc_xac_2: current.d2,
    xuc_xac_3: current.d3,
    tong: sum,
    ket_qua: sum >= 11 ? "Tài" : "Xỉu"
  };
});

// ✅ API nhiều phiên lịch sử
fastify.get("/api/taixiu/history", async () => {
  return rikResults
    .filter(r => r.d1 && r.d2 && r.d3)
    .map(i => {
      const sum = i.d1 + i.d2 + i.d3;
      return {
        phien: i.sid,
        xuc_xac_1: i.d1,
        xuc_xac_2: i.d2,
        xuc_xac_3: i.d3,
        tong: sum,
        ket_qua: sum >= 11 ? "Tài" : "Xỉu"
      };
    });
});

fastify.listen({ port: PORT, host: "0.0.0.0" }).then(addr => {
  console.log(`🚀 API chạy tại ${addr}`);
});
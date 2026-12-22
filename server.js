const express = require('express');
const path = require('path');
const WebSocket = require('ws');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = app.listen(process.env.PORT || 3000, () =>
  console.log(`Boom/Crash scanner: http://localhost:${process.env.PORT || 3000}`)
);

const DERIV_WS = 'wss://api.derivws.com/trading/v1/options/ws/public';
let socket, symbols = [], clients = new Set(), subs = new Map(), reconnectTimer;

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const c of clients) if (c.readyState === WebSocket.OPEN) c.send(msg);
}
function connectDeriv() {
  clearTimeout(reconnectTimer);
  socket = new WebSocket(DERIV_WS);
  socket.on('open', () => {
    broadcast({type:'status', connected:true, text:'متصل ببيانات Deriv العامة'});
    socket.send(JSON.stringify({active_symbols:'brief', req_id:1}));
  });
  socket.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.error) { broadcast({type:'error', message:m.error.message}); return; }
    if (m.msg_type === 'active_symbols') {
      symbols = (m.active_symbols || []).filter(s => /boom|crash/i.test(`${s.display_name} ${s.symbol}`));
      broadcast({type:'symbols', symbols:symbols.map(s=>({symbol:s.symbol,name:s.display_name}))});
      return;
    }
    if (m.msg_type === 'tick' && m.tick) {
      broadcast({type:'tick', symbol:m.tick.symbol, quote:Number(m.tick.quote), epoch:m.tick.epoch});
    }
    if (m.msg_type === 'history' && m.history) {
      broadcast({type:'history', symbol:m.echo_req?.ticks_history, prices:m.history.prices || [], times:m.history.times || []});
    }
  });
  socket.on('close', () => {
    broadcast({type:'status', connected:false, text:'انقطع الاتصال؛ تجري إعادة المحاولة'});
    reconnectTimer = setTimeout(connectDeriv, 2500);
  });
  socket.on('error', () => { try { socket.close(); } catch {} });
}
function send(o) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(o));
}
const wss = new WebSocket.Server({server, path:'/stream'});
wss.on('connection', client => {
  clients.add(client);
  client.on('close', () => clients.delete(client));
  client.on('message', raw => {
    let m; try { m=JSON.parse(raw.toString()); } catch { return; }
    if (m.type === 'subscribe' && typeof m.symbol === 'string') {
      send({ticks_history:m.symbol, count:150, end:'latest', style:'candles', granularity:60, req_id:2});
      send({ticks:m.symbol, subscribe:1, req_id:3});
    }
  });
  client.send(JSON.stringify({type:'status', connected:socket?.readyState===WebSocket.OPEN, text:'جاري الاتصال'}));
  if (symbols.length) client.send(JSON.stringify({type:'symbols', symbols:symbols.map(s=>({symbol:s.symbol,name:s.display_name}))}));
});
connectDeriv();

const express = require('express');
const path = require('path');
const WebSocket = require('ws');

const app = express();

app.use(express.static(path.join(__dirname, 'public')));

const server = app.listen(process.env.PORT || 3000, () => {
  console.log('Boom Crash Scanner Started');
});

const DERIV_WS =
  'wss://api.derivws.com/trading/v1/options/ws/public';

let deriv = null;
let symbols = [];
let reconnectTimer = null;
let clients = new Set();
let subscriptions = new Map();

function broadcast(data) {
  const message = JSON.stringify(data);

  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

function connectDeriv() {
  clearTimeout(reconnectTimer);

  deriv = new WebSocket(DERIV_WS);

  deriv.on('open', () => {
    console.log('Connected to Deriv');

    broadcast({
      type: 'status',
      connected: true,
      text: 'متصل ببيانات Deriv'
    });

    deriv.send(JSON.stringify({
      active_symbols: 'brief',
      req_id: 1
    }));
  });

  deriv.on('message', raw => {
    let data;

    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (data.error) {
      broadcast({
        type: 'error',
        message: data.error.message
      });
      return;
    }

    if (data.msg_type === 'active_symbols') {
      symbols = (data.active_symbols || [])
        .filter(s => /boom|crash/i.test(
          `${s.display_name || ''} ${s.symbol || ''}`
        ))
        .map(s => ({
          symbol: s.symbol,
          name: s.display_name
        }));

      broadcast({
        type: 'symbols',
        symbols
      });

      for (const [client, symbol] of subscriptions) {
        if (client.readyState === WebSocket.OPEN) {
          sendHistory(symbol);
        }
      }
    }

    if (data.msg_type === 'history' && data.history) {
      const symbol = data.echo_req?.ticks_history;

      broadcast({
        type: 'history',
        symbol,
        prices: data.history.prices || [],
        times: data.history.times || []
      });
    }

    if (data.msg_type === 'tick' && data.tick) {
      broadcast({
        type: 'tick',
        symbol: data.tick.symbol,
        quote: Number(data.tick.quote),
        epoch: data.tick.epoch
      });
    }
  });

  deriv.on('close', () => {
    console.log('Deriv disconnected');

    broadcast({
      type: 'status',
      connected: false,
      text: 'انقطع الاتصال؛ إعادة المحاولة'
    });

    reconnectTimer = setTimeout(connectDeriv, 3000);
  });

  deriv.on('error', error => {
    console.log('Deriv error:', error.message);
  });
}

function send(data) {
  if (deriv && deriv.readyState === WebSocket.OPEN) {
    deriv.send(JSON.stringify(data));
    return true;
  }
  return false;
}

function sendHistory(symbol) {
  send({
    ticks_history: symbol,
    count: 150,
    end: 'latest',
    style: 'ticks',
    req_id: 2
  });

  send({
    ticks: symbol,
    subscribe: 1,
    req_id: 3
  });
}

const wss = new WebSocket.Server({
  server,
  path: '/stream'
});

wss.on('connection', client => {
  clients.add(client);

  client.send(JSON.stringify({
    type: 'status',
    connected: deriv?.readyState === WebSocket.OPEN,
    text: deriv?.readyState === WebSocket.OPEN
      ? 'متصل بالخادم'
      : 'جاري الاتصال'
  }));

  if (symbols.length) {
    client.send(JSON.stringify({
      type: 'symbols',
      symbols
    }));
  }

  client.on('message', raw => {
    let message;

    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (
      message.type === 'subscribe' &&
      typeof message.symbol === 'string'
    ) {
      subscriptions.set(client, message.symbol);

      if (deriv?.readyState === WebSocket.OPEN) {
        sendHistory(message.symbol);
      }
    }
  });

  client.on('close', () => {
    clients.delete(client);
    subscriptions.delete(client);
  });
});

connectDeriv();

const $=id=>document.getElementById(id);
const ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/stream`);
let symbols=[], current='', prices=[], candles=[], lastSignal='WAIT', paper=null, watching=false;
const fmt=n=>Number.isFinite(n)?n.toFixed(5):'—';
function status(t,ok){$('status').textContent=t;$('status').style.borderColor=ok?'#238e7f':'#8b5960'}
ws.onopen=()=>status('متصل بالخادم',true);
ws.onclose=()=>status('انقطع اتصال الخادم',false);
ws.onmessage=e=>{const m=JSON.parse(e.data);
 if(m.type==='status')status(m.text,m.connected);
 if(m.type==='error')status('خطأ من مزود البيانات: '+m.message,false);
 if(m.type==='symbols'){symbols=m.symbols;$('symbol').innerHTML='';symbols.forEach(s=>{let o=document.createElement('option');o.value=s.symbol;o.textContent=`${s.name} (${s.symbol})`; $('symbol').append(o)});if(symbols.length){current=symbols[0].symbol;}}
 if(m.type==='history'&&m.symbol===current){prices=m.prices.map(Number);candles=prices.map((p,i)=>({close:p,high:p,low:p}));render();}
 if(m.type==='tick'&&m.symbol===current){prices.push(m.quote);if(prices.length>250)prices.shift();candles=prices.map(p=>({close:p,high:p,low:p}));$('price').textContent=fmt(m.quote);$('time').textContent=new Date(m.epoch*1000).toLocaleTimeString();render();}
};
function subscribe(){current=$('symbol').value;if(!current)return;prices=[];candles=[];$('price').textContent='—';ws.send(JSON.stringify({type:'subscribe',symbol:current}));watching=true;status('تتم مراقبة '+current,true)}
$('watch').onclick=subscribe;
$('symbol').onchange=()=>{if(watching)subscribe()};
function ema(a,p){if(a.length<p)return NaN;let k=2/(p+1),v=a.slice(0,p).reduce((x,y)=>x+y,0)/p;for(let i=p;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,p=14){if(a.length<=p)return NaN;let g=0,l=0;for(let i=a.length-p;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l===0?100:100-100/(1+(g/p)/(l/p))}
function std(a){let m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/a.length)}
function macd(a){let x=ema(a,12),y=ema(a,26);return x-y}
function stoch(a,p=14){if(a.length<p)return NaN;let s=a.slice(-p),lo=Math.min(...s),hi=Math.max(...s);return hi===lo?50:(a[a.length-1]-lo)/(hi-lo)*100}
function atr(a,p=14){if(a.length<=p)return NaN;let ds=[];for(let i=a.length-p;i<a.length;i++)ds.push(Math.abs(a[i]-a[i-1]));return ds.reduce((x,y)=>x+y,0)/p}
function adxProxy(a,p=14){if(a.length<=p)return NaN;let up=0,down=0;for(let i=a.length-p;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)up+=d;else down-=d}return 100*Math.abs(up-down)/(up+down||1)}
function render(){
 if(prices.length<30)return;
 const a=prices, e9=ema(a,9),e21=ema(a,21),rv=rsi(a),mc=macd(a),sk=stoch(a),at=atr(a),adx=adxProxy(a),slice=a.slice(-20),mid=slice.reduce((x,y)=>x+y,0)/slice.length,sd=std(slice),upper=mid+2*sd,lower=mid-2*sd;
 const hi=Math.max(...a.slice(-100)),lo=Math.min(...a.slice(-100)),range=hi-lo;
 const fib=[['0%',hi],['23.6%',hi-range*.236],['38.2%',hi-range*.382],['50%',hi-range*.5],['61.8%',hi-range*.618],['78.6%',hi-range*.786],['100%',lo]];
 const score=(e9>e21?1:-1)+(mc>0?1:-1)+(rv<35?1:rv>65?-1:0)+(sk<20?1:sk>80?-1:0);
 let sig='انتظار';if(score>=3)sig='إشارة صعود محتملة';else if(score<=-3)sig='إشارة هبوط محتملة';
 lastSignal=score>=3?'UP':score<=-3?'DOWN':'WAIT';
 $('signal').textContent=sig;$('signal').className='signal '+(lastSignal==='UP'?'positive':lastSignal==='DOWN'?'negative':'');
 $('confidence').textContent=`توافق قواعد المؤشرات: ${Math.abs(score)}/5 — ليست نسبة نجاح`;
 const vals=[['RSI',rv.toFixed(1)],['EMA 9',fmt(e9)],['EMA 21',fmt(e21)],['MACD',fmt(mc)],['Stochastic',sk.toFixed(1)],['ATR',fmt(at)],['ADX تقريبي',adx.toFixed(1)],['Bollinger علوي / سفلي',`${fmt(upper)} / ${fmt(lower)}`]];
 $('metrics').innerHTML=vals.map(v=>`<div class="metric"><span class="muted">${v[0]}</span><b>${v[1]}</b></div>`).join('');
 $('fib').innerHTML=fib.map(v=>`<div class="level"><span class="muted">${v[0]}</span><b>${fmt(v[1])}</b></div>`).join('');
}
$('paper').onclick=()=>{if(paper){$('paperResult').textContent='هناك صفقة افتراضية مفتوحة بالفعل.';return}if(lastSignal==='WAIT'){$('paperResult').textContent='لا توجد إشارة حالياً؛ المحاكاة لم تسجل صفقة.';return}paper={side:lastSignal,entry:prices.at(-1),time:new Date().toLocaleTimeString()};$('paperResult').textContent=`صفقة افتراضية ${paper.side==='UP'?'صعود':'هبوط'} عند ${fmt(paper.entry)} — ${paper.time}. لا يوجد أمر حقيقي.`};

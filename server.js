const http=require('http'),fs=require('fs'),crypto=require('crypto'),path=require('path');
const {BOT_TOKEN,BOT_USERNAME='',OWNER_PHONE='',OWNER_TELEGRAM_ID='',DATA_DIR='./data',PORT=3000}=process.env;
fs.mkdirSync(DATA_DIR,{recursive:true});
const FILE=path.join(DATA_DIR,'db.json');
const db=fs.existsSync(FILE)?JSON.parse(fs.readFileSync(FILE)):{users:{},msgs:[],keys:{},sessions:{},pending:{}};
const save=()=>{fs.writeFileSync(FILE+'.tmp',JSON.stringify(db));fs.renameSync(FILE+'.tmp',FILE)};
const rid=()=>crypto.randomBytes(16).toString('hex');
const hash=(p,s)=>crypto.scryptSync(String(p),s,32).toString('hex');
const codes={};
const fail=m=>{throw new Error(m)};
const all=()=>Object.values(db.users);
const isPro=u=>!!u.owner||u.proUntil===-1||u.proUntil>Date.now();
const alive=u=>u&&!(u.exp&&u.exp<Date.now());
const cleanName=n=>{n=String(n||'').trim();if(!/^[\p{L}\p{N}_]{3,20}$/u.test(n))fail('یوزرنیم: ۳ تا ۲۰ حرف یا عدد');if(all().some(u=>alive(u)&&u.name.toLowerCase()===n.toLowerCase()))fail('این یوزرنیم گرفته شده');return n};
const newUser=o=>{const u={id:rid(),proUntil:0,...o};db.users[u.id]=u;return u};
const login=u=>{const t=rid();db.sessions[t]=u.id;save();return{token:t}};
const addMsg=m=>{db.msgs.push({...m,at:Date.now()});if(db.msgs.length>5000)db.msgs.shift()};
async function tg(method,body){const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!j.ok)fail('ربات پیام نفرستاد؛ اول در ربات Start بزنید');return j.result}
const api={
 config:()=>({bot:BOT_USERNAME}),
 async code({phone,tgid}){
  phone=String(phone||'');const owner=phone===OWNER_PHONE;const old=all().find(u=>u.phone===phone);
  if(!owner&&!old&&!/^09\d{9}$/.test(phone))fail('شماره ۱۱ رقمی با 09 وارد کنید');
  const to=owner?OWNER_TELEGRAM_ID:String(tgid||'');
  if(!/^\d{5,15}$/.test(to))fail('آیدی عددی تلگرام درست نیست');
  if(old&&!owner&&old.tg!==to)fail('این شماره با آیدی تلگرام دیگری ثبت شده');
  if(codes[phone]&&Date.now()-codes[phone].at<60000)fail('یک دقیقه صبر کنید');
  const code=String(crypto.randomInt(1e9,1e10));
  await tg('sendMessage',{chat_id:to,text:'کد تایید Nova Chat: '+code});
  codes[phone]={code,to,at:Date.now(),tries:0};return{}},
 verify({phone,code}){
  const c=codes[phone];if(!c||Date.now()-c.at>300000||++c.tries>5)fail('کد منقضی شده؛ دوباره بگیرید');
  if(c.code!==String(code))fail('کد اشتباه است');delete codes[phone];
  let u=all().find(u=>u.phone===phone);
  if(!u){let name;do name='user'+crypto.randomInt(1e4,1e6);while(all().some(x=>x.name===name));u=newUser({name,phone,tg:c.to,owner:phone===OWNER_PHONE})}
  return login(u)},
 guest({name}){return login(newUser({name:cleanName(name),exp:Date.now()+3600000}))},
 state({peer},me){
  const users=all().filter(u=>alive(u)&&u.id!==me.id&&(!u.botOwner||u.botOwner===me.id||isPro(db.users[u.botOwner]))).map(u=>({id:u.id,name:u.name,phone:u.hide?'':u.phone||'',avatar:u.avatar,bot:!!u.botOwner,pro:isPro(u),owner:!!u.owner}));
  const msgs=db.msgs.filter(m=>peer===me.id?m.from===me.id&&m.to===me.id:(m.from===me.id&&m.to===peer)||(m.from===peer&&m.to===me.id)).slice(-100);
  const unread=[...new Set(db.msgs.filter(m=>m.to===me.id).slice(-30).map(m=>m.from))];
  return{me:{id:me.id,name:me.name,phone:me.phone,avatar:me.avatar,hide:!!me.hide,pro:isPro(me),owner:!!me.owner},users,msgs,unread}},
 send({to,text,sticker,color},me){
  const t=to===me.id?me:db.users[to];if(!alive(t))fail('کاربر پیدا نشد');
  if(t.owner&&t!==me&&!db.msgs.some(m=>m.from===t.id&&m.to===me.id))fail('فقط مالک می‌تواند گفتگو را شروع کند');
  text=String(text||'').slice(0,2000);if(!text.trim())return{};
  if(!['anim','pro'].includes(sticker))sticker='';
  if((sticker==='pro'||color)&&!isPro(me))fail('مخصوص کاربران پرو است');
  addMsg({from:me.id,to,text,sticker,color:/^#[0-9a-f]{6}$/i.test(color)?color:''});
  if(t.botOwner){const r=(t.rules||[]).find(r=>text.includes(r[0]));addMsg({from:t.id,to:me.id,text:r?r[1]:/سلام|hello|hi\b/i.test(text)?'سلام':'متوجه نشدم'})}
  save();return{}},
 profile({name,hide,avatar},me){
  if(name&&name!==me.name)me.name=cleanName(name);me.hide=!!hide;
  if(avatar&&/^data:image\/jpeg;base64,/.test(avatar)&&avatar.length<30000)me.avatar=avatar;save();return{}},
 bot({name,rules},me){
  if(!isPro(me))fail('مخصوص کاربران پرو است');if(all().filter(u=>u.botOwner===me.id).length>=5)fail('حداکثر ۵ ربات');
  newUser({name:cleanName(name),botOwner:me.id,rules:String(rules||'').slice(0,2000).split('\n').map(l=>l.split('=')).filter(a=>a[0]&&a[1]).map(a=>[a[0].trim(),a.slice(1).join('=').trim()])});save();return{}},
 async activate({user,pass},me){
  if(!me.phone)fail('اول با شماره ثبت نام کنید');
  const k=db.keys[user];if(!k||k.hash!==hash(pass,k.salt)||(k.usedBy&&k.usedBy!==me.id))fail('نام کاربری یا پسورد پرو اشتباه است');
  if(k.usedBy)fail('این کد قبلاً فعال شده');
  if(Object.values(db.pending).some(p=>p.uid===me.id))fail('درخواست شما در انتظار تایید است');
  const id=rid();
  await tg('sendMessage',{chat_id:OWNER_TELEGRAM_ID,text:`درخواست پرو\nیوزرنیم: ${me.name}\nشماره: ${me.phone}\nنام کاربری پرو: ${user}\nپسورد: ${pass}`,reply_markup:{inline_keyboard:[[{text:'✅ تایید',callback_data:'y'+id},{text:'❌ رد کردن',callback_data:'n'+id}]]}});
  db.pending[id]={uid:me.id,user};save();return{}},
 key({user,pass,months,buyer},me){
  if(!me.owner)fail('فقط مالک');if(!/^\w{3,20}$/.test(user)||String(pass).length<6)fail('نام کاربری انگلیسی و پسورد حداقل ۶ حرف');
  if(db.keys[user])fail('این نام کاربری تکراری است');
  const b=buyer&&all().find(u=>u.name===buyer);if(buyer&&!b)fail('خریدار پیدا نشد');
  const salt=rid();db.keys[user]={salt,hash:hash(pass,salt),months:[1,2,3,-1].includes(+months)?+months:1};
  if(b)addMsg({from:me.id,to:b.id,text:`اکانت پرو شما\nنام کاربری: ${user}\nپسورد: ${pass}`});save();return{}},
 account({phone,name},me){
  if(!me.owner)fail('فقط مالک');phone=String(phone||'').trim();if(!/^\+?\d{1,20}$/.test(phone)||all().some(u=>u.phone===phone))fail('شماره نامعتبر یا تکراری');
  return login(newUser({name:cleanName(name),phone,tg:OWNER_TELEGRAM_ID}))}
};
async function poll(offset=0){
 try{for(const u of await tg('getUpdates',{offset,timeout:30,allowed_updates:['message','callback_query']})){
  offset=u.update_id+1;const q=u.callback_query;
  if(q){if(String(q.from.id)!==OWNER_TELEGRAM_ID)continue;const id=q.data.slice(1),p=db.pending[id];let text='منقضی شده';
   if(p){const k=db.keys[p.user],me=db.users[p.uid];delete db.pending[id];text='رد شد ❌';
    if(q.data[0]==='y'&&!k.usedBy){k.usedBy=me.id;me.proUntil=k.months<0?-1:Date.now()+k.months*30*864e5;text='تایید شد ✅'}save()}
   await tg('answerCallbackQuery',{callback_query_id:q.id,text});await tg('editMessageReplyMarkup',{chat_id:q.message.chat.id,message_id:q.message.message_id})}
  else if(u.message)await tg('sendMessage',{chat_id:u.message.chat.id,text:'آیدی عددی شما: '+u.message.from.id+'\nآن را در نواچت وارد کنید.'})
 }}catch(e){console.error(e.message);await new Promise(r=>setTimeout(r,3000))}
 poll(offset)}
http.createServer((req,res)=>{
 const name=req.url.startsWith('/api/')&&req.url.slice(5);
 if(!name){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(path.join(__dirname,'public/index.html')))}
 let body='';req.on('data',d=>{body+=d;if(body.length>60000)req.destroy()});
 req.on('end',async()=>{let out,status=200;try{
  const data=JSON.parse(body||'{}');if(!Object.hasOwn(api,name))fail('نامعتبر');
  let me;if(!['config','code','verify','guest'].includes(name)){me=db.users[db.sessions[data.token]];if(!alive(me)){status=401;fail('دوباره وارد شوید')}}
  out=await api[name](data,me)}catch(e){if(status===200)status=400;out={error:e.message}}
  res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(out))})
}).listen(PORT,()=>{console.log('Nova Chat on '+PORT);if(BOT_TOKEN)poll()});

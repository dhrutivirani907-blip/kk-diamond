'use strict';
require('dotenv').config();
const express=require('express');const {Pool}=require('pg');const crypto=require('crypto');const jwt=require('jsonwebtoken');const helmet=require('helmet');const rateLimit=require('express-rate-limit');const path=require('path');
const app=express();
// Allow the GitHub Pages frontend to call this Render API.
const allowedOrigins=new Set([
  'https://dhrutivirani907-blip.github.io',
  'https://gram-invest.onrender.com'
]);
app.use((req,res,next)=>{
  const origin=req.headers.origin;
  if(origin&&allowedOrigins.has(origin)){
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization,X-Telegram-Init-Data');
  }
  if(req.method==='OPTIONS') return res.sendStatus(204);
  next();
});
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'15mb'}));
app.get('/api/health',(req,res)=>res.json({ok:true,service:'shiba-api',version:'2026-12-22-task-ads-fix'}));
app.use(rateLimit({windowMs:60_000,max:180,standardHeaders:true,legacyHeaders:false}));
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL==='false'?false:{rejectUnauthorized:false}});
const PORT=process.env.PORT||3000, BOT_TOKEN=process.env.BOT_TOKEN||'', BOT_USERNAME=(process.env.BOT_USERNAME||'ShibaInuRewardHubBot').replace(/^@/,''), MINI_APP_SHORT_NAME=process.env.MINI_APP_SHORT_NAME||'myapp', ADMIN_ID=String(process.env.ADMIN_ID||''), ADMIN_PASSWORD=process.env.ADMIN_PASSWORD||'', JWT_SECRET=process.env.JWT_SECRET||'';
const REF_REWARD=500,MIN_WITHDRAWAL=5000,TAP_LIMIT=50,ADSGRAM_REWARD=200,ADSGRAM_DAILY_LIMIT=10;
function randomId(){return crypto.randomBytes(8).toString('hex').toUpperCase().slice(0,12)}
async function initDb(){await pool.query(`CREATE TABLE IF NOT EXISTS users(id BIGSERIAL PRIMARY KEY,telegram_id TEXT UNIQUE NOT NULL,public_id TEXT UNIQUE NOT NULL,telegram_name TEXT,balance BIGINT NOT NULL DEFAULT 0,taps INT NOT NULL DEFAULT 0,ad_rounds INT NOT NULL DEFAULT 0,cooldown_until TIMESTAMPTZ,referrer_id BIGINT REFERENCES users(id),referral_awarded BOOLEAN NOT NULL DEFAULT FALSE,banned BOOLEAN NOT NULL DEFAULT FALSE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS ads(id BIGSERIAL PRIMARY KEY,user_id BIGINT REFERENCES users(id),nonce TEXT UNIQUE NOT NULL,status TEXT NOT NULL DEFAULT 'started',created_at TIMESTAMPTZ DEFAULT NOW(),completed_at TIMESTAMPTZ,provider TEXT NOT NULL DEFAULT 'monetag');
CREATE TABLE IF NOT EXISTS tasks(id BIGSERIAL PRIMARY KEY,name TEXT NOT NULL,url TEXT NOT NULL,reward BIGINT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE TABLE IF NOT EXISTS task_claims(id BIGSERIAL PRIMARY KEY,user_id BIGINT REFERENCES users(id),task_id BIGINT REFERENCES tasks(id),claimed_at TIMESTAMPTZ DEFAULT NOW(),UNIQUE(user_id,task_id));
CREATE TABLE IF NOT EXISTS withdrawals(id BIGSERIAL PRIMARY KEY,user_id BIGINT REFERENCES users(id),amount BIGINT NOT NULL,address TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),admin_note TEXT);
CREATE TABLE IF NOT EXISTS admin_logs(id BIGSERIAL PRIMARY KEY,action TEXT NOT NULL,details JSONB,created_at TIMESTAMPTZ DEFAULT NOW());
CREATE INDEX IF NOT EXISTS users_telegram_idx ON users(telegram_id);CREATE INDEX IF NOT EXISTS withdrawals_status_idx ON withdrawals(status);`);
  // Upgrade older databases in-place. CREATE TABLE IF NOT EXISTS does not add columns to existing tables.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_id TEXT;\n    ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_name TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS balance BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS taps INT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ad_rounds INT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS cooldown_until TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS referrer_id BIGINT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_awarded BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE users ADD COLUMN IF NOT EXISTS total_taps BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS withdrawal_ads INT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS withdrawal_unlock_until TIMESTAMPTZ;
    UPDATE users SET balance=0 WHERE balance IS NULL;
    UPDATE users SET taps=0 WHERE taps IS NULL;
    UPDATE users SET ad_rounds=0 WHERE ad_rounds IS NULL;
    ALTER TABLE users ALTER COLUMN balance SET DEFAULT 0;
    ALTER TABLE users ALTER COLUMN balance SET NOT NULL;
    ALTER TABLE users ALTER COLUMN taps SET DEFAULT 0;
    ALTER TABLE users ALTER COLUMN taps SET NOT NULL;
    ALTER TABLE users ALTER COLUMN ad_rounds SET DEFAULT 0;
    ALTER TABLE users ALTER COLUMN ad_rounds SET NOT NULL;
    UPDATE users SET public_id=upper(substr(md5(random()::text || clock_timestamp()::text),1,12)) WHERE public_id IS NULL OR public_id='';
    ALTER TABLE users ALTER COLUMN public_id SET NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS users_public_id_unique_idx ON users(public_id);
    CREATE UNIQUE INDEX IF NOT EXISTS users_telegram_unique_idx ON users(telegram_id);
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS user_id BIGINT;
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS nonce TEXT;
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'started';
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
    ALTER TABLE ads ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'legacy';
    ALTER TABLE ads ALTER COLUMN provider SET DEFAULT 'monetag';
    CREATE UNIQUE INDEX IF NOT EXISTS ads_nonce_unique_idx ON ads(nonce);
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS name TEXT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS url TEXT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reward BIGINT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE task_claims ADD COLUMN IF NOT EXISTS user_id BIGINT;
    ALTER TABLE task_claims ADD COLUMN IF NOT EXISTS task_id BIGINT;
    ALTER TABLE task_claims ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ DEFAULT NOW();
    CREATE UNIQUE INDEX IF NOT EXISTS task_claims_user_task_unique_idx ON task_claims(user_id,task_id);
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS user_id BIGINT;
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS amount BIGINT;
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS address TEXT;
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS admin_note TEXT;
    CREATE INDEX IF NOT EXISTS withdrawals_status_idx ON withdrawals(status);
    ALTER TABLE admin_logs ADD COLUMN IF NOT EXISTS action TEXT;
    ALTER TABLE admin_logs ADD COLUMN IF NOT EXISTS details JSONB;
    ALTER TABLE admin_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
  `);
}
function verifyTelegram(initData){
  if(!BOT_TOKEN) throw Object.assign(new Error('Server BOT_TOKEN is not configured.'),{status:503});
  if(!initData) throw Object.assign(new Error('Telegram session data is missing. Open the Mini App from the bot.'),{status:401});
  const p=new URLSearchParams(initData);
  const hash=p.get('hash')||'';
  if(!/^[a-f0-9]{64}$/i.test(hash)) throw Object.assign(new Error('Invalid Telegram session signature.'),{status:401});
  p.delete('hash');
  const data=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
  const secret=crypto.createHmac('sha256','WebAppData').update(BOT_TOKEN).digest();
  const check=crypto.createHmac('sha256',secret).update(data).digest();
  const supplied=Buffer.from(hash,'hex');
  if(supplied.length!==check.length||!crypto.timingSafeEqual(check,supplied)) throw Object.assign(new Error('Telegram authentication failed. Confirm that Render BOT_TOKEN belongs to the same bot that hosts this Mini App.'),{status:401});
  const authDate=Number(p.get('auth_date')||0);
  if(!authDate||Date.now()/1000-authDate>86400) throw Object.assign(new Error('Telegram session expired. Close and reopen the Mini App.'),{status:401});
  let u;
  try{u=JSON.parse(p.get('user')||'{}')}catch{throw Object.assign(new Error('Telegram user data is invalid.'),{status:401})}
  if(!u.id) throw Object.assign(new Error('Telegram user data is missing.'),{status:401});
  return u;
}
async function auth(req,res,next){
  try{
    const telegramUser=verifyTelegram(req.headers['x-telegram-init-data']);
    let r=await pool.query('SELECT * FROM users WHERE telegram_id=$1',[String(telegramUser.id)]);
    if(!r.rowCount){
      let publicId;
      do{publicId=randomId()}while((await pool.query('SELECT 1 FROM users WHERE public_id=$1',[publicId])).rowCount);
      r=await pool.query(
        'INSERT INTO users(telegram_id,public_id,telegram_name) VALUES($1,$2,$3) ON CONFLICT(telegram_id) DO UPDATE SET last_seen=NOW() RETURNING *',
        [String(telegramUser.id),publicId,[telegramUser.first_name,telegramUser.last_name].filter(Boolean).join(' ')]
      );
    }else{
      await pool.query('UPDATE users SET last_seen=NOW() WHERE id=$1',[r.rows[0].id]);
    }
    if(r.rows[0].banned) throw Object.assign(new Error('This account is blocked.'),{status:403});
    req.user=r.rows[0];
    req.telegram=telegramUser;
    return next();
  }catch(e){
    if(e.status) return res.status(e.status).json({error:e.message});
    console.error('Authentication/database error:',e);
    return res.status(500).json({error:'Server database error during authentication. Check the Render database connection and migrations.'});
  }
}
function adminAuth(req,res,next){try{const h=req.headers.authorization||'';const t=h.startsWith('Bearer ')?h.slice(7):'';const d=jwt.verify(t,JWT_SECRET);if(d.role!=='admin'||String(d.id)!==ADMIN_ID)throw Error();next()}catch{res.status(401).json({error:'Admin login required.'})}}
async function log(action,details){await pool.query('INSERT INTO admin_logs(action,details) VALUES($1,$2)',[action,details||{}])}
app.get('/health',async(req,res)=>{
  let databaseConnected=false;
  try{await pool.query('SELECT 1');databaseConnected=true}catch(e){console.error('Health check database error:',e.message)}
  res.status(databaseConnected?200:503).json({
    ok:databaseConnected,
    service:'SHIBA INU Reward API',
    databaseConfigured:!!process.env.DATABASE_URL,
    databaseConnected,
    botTokenConfigured:!!BOT_TOKEN,
    botUsername:BOT_USERNAME,
    miniAppShortName:MINI_APP_SHORT_NAME
  });
});
app.post('/api/bootstrap',auth,async(req,res)=>{try{const u=req.user;let user=null;const client=await pool.connect();try{await client.query('BEGIN');user=(await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[u.id])).rows[0];const start=String(req.body.startParam||'');const refId=start.startsWith('ref_')?start.slice(4):'';if(!user.referrer_id&&!user.referral_awarded&&refId){const rr=await client.query('SELECT id FROM users WHERE public_id=$1',[refId]);if(rr.rowCount&&String(rr.rows[0].id)!==String(user.id)){await client.query('UPDATE users SET referrer_id=$1 WHERE id=$2',[rr.rows[0].id,user.id]);user.referrer_id=rr.rows[0].id;}}if(!user.referral_awarded&&user.referrer_id&&String(user.referrer_id)!==String(user.id)){await client.query('UPDATE users SET balance=balance+$1 WHERE id=$2',[REF_REWARD,user.referrer_id]);await client.query('UPDATE users SET referral_awarded=TRUE WHERE id=$1',[user.id]);}await client.query('UPDATE users SET last_seen=NOW() WHERE id=$1',[u.id]);await client.query('COMMIT');user=(await client.query('SELECT * FROM users WHERE id=$1',[u.id])).rows[0];}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}const c=await pool.query('SELECT COUNT(*)::int n FROM users WHERE referrer_id=$1 AND referral_awarded=TRUE',[u.id]);const adCount=await pool.query("SELECT COUNT(*)::int n FROM ads WHERE user_id=$1 AND provider='monetag' AND status='completed'",[u.id]);res.json({user:{publicId:user.public_id},state:{balance:user.balance,taps:user.taps,totalTaps:user.total_taps,completedAds:adCount.rows[0].n,adRounds:user.ad_rounds,cooldownUntil:user.cooldown_until},referralCount:c.rows[0].n,referralLink:`https://t.me/${BOT_USERNAME}/${MINI_APP_SHORT_NAME}?startapp=ref_${user.public_id}`})}catch(e){console.error('Bootstrap/account initialization failed:',{message:e.message,code:e.code,detail:e.detail,stack:e.stack});res.status(500).json({error:'Account initialization failed. Check the Render database schema and server logs.'})}});
app.post('/api/tap',auth,async(req,res)=>{const count=Math.max(1,Math.min(5,Math.floor(Number(req.body?.count)||1)));const c=await pool.connect();try{await c.query('BEGIN');const u=(await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[req.user.id])).rows[0];if(u.taps>=TAP_LIMIT)throw Object.assign(new Error('Tap limit reached. Watch a Monetag video ad.'),{status:429});const accepted=Math.min(count,TAP_LIMIT-u.taps);const r=await c.query('UPDATE users SET balance=balance+$1,taps=taps+$2,total_taps=total_taps+$2 WHERE id=$3 RETURNING balance,taps,total_taps',[accepted,accepted,u.id]);await c.query('COMMIT');res.json({state:{balance:r.rows[0].balance,taps:r.rows[0].taps,totalTaps:r.rows[0].total_taps,adRounds:0,cooldownUntil:null}})}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message||'Tap failed'})}finally{c.release()}});
// Monetag session is server-timed; tap progress resets only after a 12-second session.
app.post('/api/monetag/start',auth,async(req,res)=>{const u=(await pool.query('SELECT taps FROM users WHERE id=$1',[req.user.id])).rows[0];if(u.taps<TAP_LIMIT)return res.status(400).json({error:'Complete 50 taps before watching a Monetag video.'});const nonce=crypto.randomBytes(24).toString('hex');await pool.query("INSERT INTO ads(user_id,nonce,status,provider) VALUES($1,$2,'started','monetag')",[req.user.id,nonce]);res.json({nonce})});
app.post('/api/monetag/complete',auth,async(req,res)=>{const {nonce}=req.body||{};const c=await pool.connect();try{await c.query('BEGIN');const a=await c.query("SELECT * FROM ads WHERE nonce=$1 AND user_id=$2 AND provider='monetag' AND status='started' AND created_at<=NOW()-INTERVAL '12 seconds' AND created_at>NOW()-INTERVAL '15 minutes' FOR UPDATE",[nonce,req.user.id]);if(!a.rowCount)throw Object.assign(new Error('Watch ads minimum 12 seconds. Ad session invalid or too short.'),{status:400});const u=(await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[req.user.id])).rows[0];if(u.taps<TAP_LIMIT)throw Object.assign(new Error('Complete 50 taps before watching a Monetag video.'),{status:400});const r=await c.query('UPDATE users SET taps=0 WHERE id=$1 RETURNING balance,taps,total_taps',[u.id]);await c.query("UPDATE ads SET status='completed',completed_at=NOW() WHERE id=$1",[a.rows[0].id]);await c.query('COMMIT');res.json({state:{balance:r.rows[0].balance,taps:r.rows[0].taps,totalTaps:r.rows[0].total_taps,adRounds:0,cooldownUntil:null}})}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message||'Monetag completion failed'})}finally{c.release()}});
app.get('/api/adsgram/status',auth,async(req,res)=>{const r=await pool.query("SELECT COUNT(*)::int n FROM ads WHERE user_id=$1 AND provider='adsgram' AND status='completed' AND completed_at >= (date_trunc('day',NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')",[req.user.id]);res.json({completed:r.rows[0].n,limit:ADSGRAM_DAILY_LIMIT})});
app.post('/api/adsgram/start',auth,async(req,res)=>{const r=await pool.query("SELECT COUNT(*)::int n FROM ads WHERE user_id=$1 AND provider='adsgram' AND status='completed' AND completed_at >= (date_trunc('day',NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')",[req.user.id]);if(r.rows[0].n>=ADSGRAM_DAILY_LIMIT)return res.status(429).json({error:'Daily AdsGram limit reached.'});const nonce=crypto.randomBytes(24).toString('hex');await pool.query("INSERT INTO ads(user_id,nonce,status,provider) VALUES($1,$2,'started','adsgram')",[req.user.id,nonce]);res.json({nonce})});
app.post('/api/adsgram/complete',auth,async(req,res)=>{const {nonce}=req.body||{},duration=Number(req.body?.duration)||0;const c=await pool.connect();try{await c.query('BEGIN');const a=await c.query("SELECT * FROM ads WHERE nonce=$1 AND user_id=$2 AND provider='adsgram' AND status='started' AND created_at<=NOW()-INTERVAL '10 seconds' AND created_at>NOW()-INTERVAL '15 minutes' FOR UPDATE",[nonce,req.user.id]);if(!a.rowCount)throw Object.assign(new Error('AdsGram session invalid or expired.'),{status:400});const daily=await c.query("SELECT COUNT(*)::int n FROM ads WHERE user_id=$1 AND provider='adsgram' AND status='completed' AND completed_at >= (date_trunc('day',NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')",[req.user.id]);if(daily.rows[0].n>=ADSGRAM_DAILY_LIMIT)throw Object.assign(new Error('Daily AdsGram limit reached.'),{status:429});const r=await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2 RETURNING balance,taps',[ADSGRAM_REWARD,req.user.id]);await c.query("UPDATE ads SET status='completed',completed_at=NOW() WHERE id=$1",[a.rows[0].id]);await c.query('COMMIT');res.json({state:{balance:r.rows[0].balance,taps:r.rows[0].taps,totalTaps:r.rows[0].total_taps,adRounds:0,cooldownUntil:null},completed:daily.rows[0].n+1})}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message||'AdsGram completion failed'})}finally{c.release()}});
app.get('/api/withdrawal-ads/status',auth,async(req,res)=>{const u=(await pool.query('SELECT withdrawal_ads,withdrawal_unlock_until FROM users WHERE id=$1',[req.user.id])).rows[0];let progress=Number(u.withdrawal_ads)||0,until=u.withdrawal_unlock_until;if(until&&new Date(until).getTime()<=Date.now()){await pool.query('UPDATE users SET withdrawal_ads=0,withdrawal_unlock_until=NULL WHERE id=$1',[req.user.id]);progress=0;until=null;}res.json({progress,unlocked:!!until&&new Date(until).getTime()>Date.now(),unlockUntil:until});});
app.post('/api/withdrawal-ads/start',auth,async(req,res)=>{const u=(await pool.query('SELECT withdrawal_ads,withdrawal_unlock_until FROM users WHERE id=$1',[req.user.id])).rows[0];if(u.withdrawal_unlock_until&&new Date(u.withdrawal_unlock_until).getTime()>Date.now())return res.status(400).json({error:'Withdrawal is already unlocked.'});if(Number(u.withdrawal_ads)>=10)return res.status(400).json({error:'Your withdrawal unlock is being activated.'});const nonce=crypto.randomBytes(24).toString('hex');await pool.query("INSERT INTO ads(user_id,nonce,status,provider) VALUES($1,$2,'started','withdrawal_ads')",[req.user.id,nonce]);res.json({nonce});});
app.post('/api/withdrawal-ads/complete',auth,async(req,res)=>{const {nonce}=req.body||{};const c=await pool.connect();try{await c.query('BEGIN');const a=await c.query("SELECT * FROM ads WHERE nonce=$1 AND user_id=$2 AND provider='withdrawal_ads' AND status='started' AND created_at<=NOW()-INTERVAL '10 seconds' AND created_at>NOW()-INTERVAL '15 minutes' FOR UPDATE",[nonce,req.user.id]);if(!a.rowCount)throw Object.assign(new Error('Watch the ad for at least 12 seconds.'),{status:400});const u=(await c.query('SELECT withdrawal_ads,withdrawal_unlock_until FROM users WHERE id=$1 FOR UPDATE',[req.user.id])).rows[0];if(u.withdrawal_unlock_until&&new Date(u.withdrawal_unlock_until).getTime()>Date.now())throw Object.assign(new Error('Withdrawal already unlocked.'),{status:400});const progress=Math.min(10,Number(u.withdrawal_ads)+1);const unlocked=progress>=10;const r=await c.query("UPDATE users SET withdrawal_ads=$1,withdrawal_unlock_until=CASE WHEN $2 THEN NOW()+INTERVAL '6 hours' ELSE NULL END WHERE id=$3 RETURNING balance,taps,total_taps,withdrawal_unlock_until",[unlocked?10:progress,unlocked,req.user.id]);await c.query("UPDATE ads SET status='completed',completed_at=NOW() WHERE id=$1",[a.rows[0].id]);await c.query('COMMIT');res.json({progress,unlocked,unlockUntil:r.rows[0].withdrawal_unlock_until,state:{balance:r.rows[0].balance,taps:r.rows[0].taps,totalTaps:r.rows[0].total_taps}});}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message||'Ad progress failed.'});}finally{c.release();}});
app.get('/api/tasks',auth,async(req,res)=>{try{const r=await pool.query('SELECT t.id,t.name,t.url,t.reward,EXISTS(SELECT 1 FROM task_claims c WHERE c.task_id=t.id AND c.user_id=$1) claimed FROM tasks t WHERE t.active=TRUE ORDER BY t.id DESC',[req.user.id]);res.json({tasks:r.rows});}catch(e){console.error('GET /api/tasks failed:',e);res.status(500).json({error:'Tasks could not be loaded. Please check the tasks table and database migration.'});}});
app.post('/api/tasks/:id/claim',auth,async(req,res)=>{const c=await pool.connect();try{await c.query('BEGIN');const t=await c.query('SELECT * FROM tasks WHERE id=$1 AND active=TRUE',[req.params.id]);if(!t.rowCount)throw Object.assign(new Error('Task not found.'),{status:404});await c.query('INSERT INTO task_claims(user_id,task_id) VALUES($1,$2)',[req.user.id,t.rows[0].id]);const r=await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2 RETURNING balance',[t.rows[0].reward,req.user.id]);await c.query('COMMIT');res.json({balance:r.rows[0].balance})}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:e.status||500).json({error:e.code==='23505'?'Task already claimed.':e.message})}finally{c.release()}});
app.get('/api/profile',auth,async(req,res)=>{const u=(await pool.query('SELECT * FROM users WHERE id=$1',[req.user.id])).rows[0];const c=await pool.query('SELECT COUNT(*)::int n FROM users WHERE referrer_id=$1 AND referral_awarded=TRUE',[u.id]);res.json({user:{publicId:u.public_id},balance:u.balance,referralCount:c.rows[0].n,referralLink:`https://t.me/${BOT_USERNAME}/${MINI_APP_SHORT_NAME}?startapp=ref_${u.public_id}`})});
app.post('/api/withdrawals',auth,async(req,res)=>{const address=String(req.body.address||'').trim(),amount=Number(req.body.amount);if(!/^0x[a-fA-F0-9]{40}$/.test(address))return res.status(400).json({error:'Enter a valid BEP20 address.'});if(!Number.isSafeInteger(amount)||amount<MIN_WITHDRAWAL)return res.status(400).json({error:`Minimum withdrawal is ${MIN_WITHDRAWAL} SHIBA.`});const c=await pool.connect();try{await c.query('BEGIN');const u=(await c.query('SELECT balance,withdrawal_ads,withdrawal_unlock_until FROM users WHERE id=$1 FOR UPDATE',[req.user.id])).rows[0];if(!u.withdrawal_unlock_until||new Date(u.withdrawal_unlock_until).getTime()<=Date.now())throw Object.assign(new Error('Complete 10 AdsGram ads to unlock withdrawals for 6 hours.'),{status:403});if(Number(u.balance)<amount)throw Object.assign(new Error('Insufficient SHIBA balance.'),{status:400});await c.query('UPDATE users SET balance=balance-$1 WHERE id=$2',[amount,req.user.id]);await c.query('INSERT INTO withdrawals(user_id,amount,address) VALUES($1,$2,$3)',[req.user.id,amount,address]);await c.query('COMMIT');const b=(await pool.query('SELECT balance FROM users WHERE id=$1',[req.user.id])).rows[0].balance;res.json({balance:b})}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message})}finally{c.release()}});
app.get('/api/withdrawals',auth,async(req,res)=>{const r=await pool.query('SELECT id,amount,address,status,created_at "createdAt" FROM withdrawals WHERE user_id=$1 ORDER BY id DESC',[req.user.id]);res.json({withdrawals:r.rows})});
app.post('/api/admin/login',async(req,res)=>{if(!ADMIN_ID||!ADMIN_PASSWORD||!JWT_SECRET)return res.status(500).json({error:'Admin environment is not configured.'});const id=String(req.body.telegramId||ADMIN_ID);const supplied=crypto.createHash('sha256').update(String(req.body.password||'')).digest();const expected=crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();if(id!==ADMIN_ID||!crypto.timingSafeEqual(supplied,expected))return res.status(401).json({error:'Invalid admin credentials.'});res.json({token:jwt.sign({role:'admin',id:ADMIN_ID},JWT_SECRET,{expiresIn:'12h'})})});
app.get('/api/admin/overview',adminAuth,async(req,res)=>{const q=async(sql)=>(await pool.query(sql)).rows[0].n;const [totalUsers,totalAds,monetagAds,adsgramAds,totalBalance,totalWithdrawals,completedWithdrawals]=await Promise.all([q('SELECT COUNT(*)::bigint n FROM users'),q("SELECT COUNT(*)::bigint n FROM ads WHERE status='completed'"),q("SELECT COUNT(*)::bigint n FROM ads WHERE status='completed' AND provider='monetag'"),q("SELECT COUNT(*)::bigint n FROM ads WHERE status='completed' AND provider='adsgram'"),q('SELECT COALESCE(SUM(balance),0)::bigint n FROM users'),q('SELECT COALESCE(SUM(amount),0)::bigint n FROM withdrawals'),q("SELECT COALESCE(SUM(amount),0)::bigint n FROM withdrawals WHERE status='completed'")]);const w=await pool.query(`SELECT w.id,w.amount,w.address,w.status,u.public_id "publicId",u.telegram_name "telegramName" FROM withdrawals w JOIN users u ON u.id=w.user_id WHERE w.status='pending' ORDER BY w.id`);res.json({totalUsers,totalAds,monetagAds,adsgramAds,totalBalance,totalWithdrawals,completedWithdrawals,withdrawals:w.rows})});
app.patch('/api/admin/withdrawals/:id',adminAuth,async(req,res)=>{const status=req.body.status;if(!['completed','rejected'].includes(status))return res.status(400).json({error:'Status must be completed or rejected.'});const c=await pool.connect();try{await c.query('BEGIN');const r=await c.query('SELECT * FROM withdrawals WHERE id=$1 FOR UPDATE',[req.params.id]);if(!r.rowCount)throw Object.assign(new Error('Request not found.'),{status:404});if(r.rows[0].status!=='pending')throw Object.assign(new Error('Request already processed.'),{status:409});if(status==='rejected')await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2',[r.rows[0].amount,r.rows[0].user_id]);await c.query('UPDATE withdrawals SET status=$1,updated_at=NOW() WHERE id=$2',[status,req.params.id]);await c.query('COMMIT');await log('withdrawal_status',{withdrawalId:req.params.id,status});res.json({ok:true})}catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.message})}finally{c.release()}});
app.post('/api/admin/tasks',adminAuth,async(req,res)=>{const name=String(req.body.name||'').trim(),url=String(req.body.url||''),reward=Number(req.body.reward);try{const u=new URL(url);if(!['https:','http:'].includes(u.protocol))throw Error()}catch{return res.status(400).json({error:'Enter a valid task URL.'})}if(!name||!Number.isSafeInteger(reward)||reward<1)return res.status(400).json({error:'Task name and positive reward required.'});const r=await pool.query('INSERT INTO tasks(name,url,reward) VALUES($1,$2,$3) RETURNING id',[name,url,reward]);await log('task_created',{id:r.rows[0].id,name,reward});res.json({ok:true,id:r.rows[0].id})});
app.patch('/api/admin/users/:publicId',adminAuth,async(req,res)=>{const r=await pool.query('UPDATE users SET banned=$1 WHERE public_id=$2 RETURNING id',[!!req.body.banned,req.params.publicId]);if(!r.rowCount)return res.status(404).json({error:'User not found.'});await log('user_ban',{publicId:req.params.publicId,banned:!!req.body.banned});res.json({ok:true})});

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function telegramRequest(method,body,isForm=false){
  for(let attempt=0;attempt<5;attempt++){
    await sleep(50);
    const response=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{
      method:'POST',
      headers:isForm?undefined:{'content-type':'application/json'},
      body:isForm?body:JSON.stringify(body)
    });
    const data=await response.json().catch(()=>({ok:false,description:'Telegram returned an unreadable response.'}));
    if(response.status===429){
      await sleep(Math.max(1,Number(data.parameters?.retry_after||2))*1000+250);
      continue;
    }
    return data;
  }
  return {ok:false,description:'Telegram rate limit persisted after retries.'};
}
async function telegramSend(chatId,message){
  return telegramRequest('sendMessage',{chat_id:chatId,text:message,disable_web_page_preview:true});
}
async function telegramSendPhoto(chatId,message,imageBuffer,imageMime,imageName){
  const form=new FormData();
  form.append('chat_id',String(chatId));
  form.append('photo',new Blob([imageBuffer],{type:imageMime}),imageName||'broadcast-image');
  if(message)form.append('caption',message.slice(0,1024));
  const photoResult=await telegramRequest('sendPhoto',form,true);
  if(!photoResult.ok)return photoResult;
  if(message.length>1024){
    const textResult=await telegramSend(chatId,message);
    if(!textResult.ok)return textResult;
  }
  return photoResult;
}
app.post('/api/admin/broadcast',adminAuth,async(req,res)=>{
  const message=String(req.body.message||'').trim();
  const imageBase64=String(req.body.imageBase64||'');
  const imageMime=String(req.body.imageMime||'');
  const imageName=String(req.body.imageName||'broadcast-image');
  if(!message&&!imageBase64)return res.status(400).json({error:'Enter a message or select an image.'});
  if(message.length>4000)return res.status(400).json({error:'Message must be 1-4000 characters.'});
  if(!BOT_TOKEN)return res.status(500).json({error:'BOT_TOKEN is missing.'});
  let imageBuffer=null;
  if(imageBase64){
    if(!['image/jpeg','image/png','image/webp'].includes(imageMime))return res.status(400).json({error:'Only JPG, PNG or WEBP images are supported.'});
    try{imageBuffer=Buffer.from(imageBase64,'base64')}catch{return res.status(400).json({error:'Invalid image upload.'})}
    if(!imageBuffer.length||imageBuffer.length>9*1024*1024)return res.status(400).json({error:'Image must be smaller than 9 MB.'});
  }
  try{
    const users=await pool.query('SELECT telegram_id FROM users WHERE banned=FALSE');
    let sent=0,failed=0;
    const errors=[];
    for(const u of users.rows){
      try{
        const result=imageBuffer
          ?await telegramSendPhoto(u.telegram_id,message,imageBuffer,imageMime,imageName)
          :await telegramSend(u.telegram_id,message);
        if(result.ok)sent++;
        else{
          failed++;
          if(errors.length<5)errors.push(String(result.description||'Telegram send failed').slice(0,180));
        }
      }catch(error){
        failed++;
        if(errors.length<5)errors.push(String(error.message||error).slice(0,180));
      }
    }
    await log('broadcast',{sent,failed,total:users.rowCount,withImage:!!imageBuffer,errors});
    res.json({sent,failed,total:users.rowCount,errors});
  }catch(error){
    console.error('Broadcast failed:',error);
    res.status(500).json({error:'Broadcast failed: '+String(error.message||error).slice(0,180)});
  }
});
// Telegram bot polling: /start registers a user; Mini App link uses startapp deep links.
let offset=0;async function botPoll(){if(!BOT_TOKEN)return;try{const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);const d=await r.json();if(d.ok)for(const u of d.result){offset=u.update_id+1;if(u.message?.text?.startsWith('/start')){const from=u.message.from;const payload=u.message.text.split(' ')[1]||'';const ref=payload.startsWith('ref_')?payload.slice(4):'';const existing=await pool.query('SELECT id FROM users WHERE telegram_id=$1',[String(from.id)]);if(!existing.rowCount){let referrer=null;if(ref){const rr=await pool.query('SELECT id FROM users WHERE public_id=$1',[ref]);if(rr.rowCount&&String(rr.rows[0].id)!==String(from.id))referrer=rr.rows[0].id}let publicId;do{publicId=randomId()}while((await pool.query('SELECT 1 FROM users WHERE public_id=$1',[publicId])).rowCount);await pool.query('INSERT INTO users(telegram_id,public_id,telegram_name,referrer_id) VALUES($1,$2,$3,$4)',[String(from.id),publicId,[from.first_name,from.last_name].filter(Boolean).join(' '),referrer])}const appLink=`https://t.me/${BOT_USERNAME}/${MINI_APP_SHORT_NAME}?startapp=${ref?'ref_'+ref:''}`;await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:from.id,text:'Welcome to $SHIBA INU$! Open your earning app:',reply_markup:{inline_keyboard:[[{text:'🚀 Open SHIBA INU App',url:appLink}]]}})}).catch(()=>{});}}}catch(e){console.error('Bot polling:',e.message)}setTimeout(botPoll,1500)}
app.use(express.static(path.join(__dirname)));
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'index.html')));app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'index.html')));
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Internal server error.'})});
initDb().then(()=>{
  app.listen(PORT,()=>console.log(`SHIBA API listening on ${PORT}`));
  if(!BOT_TOKEN) console.error('CONFIG ERROR: BOT_TOKEN is missing in Render environment.');
  if(!process.env.DATABASE_URL) console.error('CONFIG ERROR: DATABASE_URL is missing in Render environment.');
  botPoll();
}).catch(e=>{console.error('Database initialization/migration failed:',e);process.exit(1)});

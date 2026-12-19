'use strict';
const crypto = require('node:crypto');
const readline = require('node:readline');
const rl = readline.createInterface({input:process.stdin,output:process.stdout});
const ask = q => new Promise(r=>rl.question(q,r));
(async()=>{
 const username=(await ask('Admin username (4-40 chars): ')).trim();
 if(!/^[A-Za-z0-9._-]{4,40}$/.test(username)) throw new Error('Invalid username');
 const password=await ask('Admin password (12+ chars; input visible): ');
 if(password.length<12||password.length>128) throw new Error('Password must be 12-128 chars');
 const salt=crypto.randomBytes(16).toString('hex');
 const hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k.toString('hex'))));
 console.log('Copy these three values into Render Environment. Do not share them:');
 console.log('ADMIN_USERNAME='+username); console.log('ADMIN_SALT='+salt); console.log('ADMIN_PASSWORD_HASH='+hash);
 rl.close();
})().catch(e=>{console.error(e.message);rl.close();process.exit(1)});

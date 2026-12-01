// Run on a trusted local computer. Never pass passwords on the command line.
import {randomBytes,randomUUID,pbkdf2Sync} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Interactive trusted terminal required');
let muted=false;
const output=new Writable({write(chunk,_enc,cb){if(!muted)process.stdout.write(chunk);cb();}});
const rl=createInterface({input:process.stdin,output,terminal:true});
let email,name,password,confirmation;
try{
 email=(await rl.question('Administrator email (confirm ownership independently): ')).trim().toLowerCase();
 name=(await rl.question('Administrator name: ')).trim();
 process.stdout.write('New unique password (minimum 16 characters, hidden): ');muted=true;password=await rl.question('');
 process.stdout.write('\nRepeat password (hidden): ');confirmation=await rl.question('');muted=false;process.stdout.write('\n');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||name.length>100||password.length<16||password.length>128||password!==confirmation)throw Error('Invalid input or password mismatch');
 if(await rl.question('Confirm verified email ownership and authorization to create the first production admin. Type PROVISION: ')!=='PROVISION')throw Error('Cancelled');
}finally{rl.close();}
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const id=randomUUID(),salt=randomBytes(16).toString('hex'),hash=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
password=confirmation='';
const q=quote;
const sql=`INSERT INTO user_profiles(id,auth_subject,display_name,status) SELECT ${q(id)},${q('local:'+id)},${q(name)},'active' WHERE NOT EXISTS(SELECT 1 FROM user_roles WHERE role_id='admin');
INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) SELECT ${q(id)},${q(email)},${q(hash)},${q(salt)},100000,CURRENT_TIMESTAMP WHERE EXISTS(SELECT 1 FROM user_profiles WHERE id=${q(id)});
INSERT INTO user_roles(user_id,role_id) SELECT ${q(id)},'admin' WHERE EXISTS(SELECT 1 FROM auth_credentials WHERE user_id=${q(id)});
INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) SELECT ${q(randomUUID())},${q(id)},'provision','user_profiles',${q(id)} WHERE EXISTS(SELECT 1 FROM user_roles WHERE user_id=${q(id)} AND role_id='admin');
SELECT COUNT(*) AS provisioned FROM user_roles WHERE user_id=${q(id)} AND role_id='admin';`;
const dir=mkdtempSync(join(tmpdir(),'dsgh-admin-')),file=join(dir,'provision.sql');
try{writeFileSync(file,sql,{mode:0o600});const executable=process.platform==='win32'?'npx.cmd':'npx';const result=spawnSync(executable,['wrangler','d1','execute','DB','--remote','--file',file],{stdio:'inherit',shell:process.platform==='win32'});if(result.status!==0)throw Error('Provisioning command failed. Inspect database before retrying.');console.log('Inspect provisioned count: 1 means created; 0 means existing administrator prevented creation.');}finally{rmSync(dir,{recursive:true,force:true});}

// 회원 정보 수정 SQL(202612080001): 본인·관리자만 수정, 복사본 테이블(자격증·질문·답변·기부금 대장·미발송 문자)까지 함께 반영.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('member profile update: self or admin only; copies in other tables follow; failures roll back',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth,storage TO anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,metadata jsonb);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;`);
 const bootstrap=await fs.readFile(new URL('../database_setup.sql',import.meta.url),'utf8');await db.exec(bootstrap.slice(0,bootstrap.indexOf('-- Row Level Security')));
 await db.exec('DROP TABLE donation_receipts');
 for(const table of ['users','courses','lectures','enrollments','payments','progress','qa_posts','qa_answers','certificates','exam_attempts']) await db.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
 const s1='11111111-1111-4111-8111-111111111111',s2='33333333-3333-4333-8333-333333333333',admin='22222222-2222-4222-8222-222222222222';
 await db.exec(`INSERT INTO auth.users VALUES('${s1}'),('${s2}'),('${admin}');
 INSERT INTO users(id,password,name,birth_date,phone,member_no,role) VALUES
  ('s1','x','홍길동','1965-03-12','010-1111-1111','M1','student'),('s2','x','김철수','1970-01-01','01033333333','M3','student'),('admin','x','관리자','1980-01-01','01022222222','M2','admin');
 INSERT INTO courses(id,title) VALUES('c1','Course');
 INSERT INTO lectures(id,course_id,order_index,title,duration_seconds,video_url) VALUES('l1','c1',1,'First',100,'first.mp4');`);
 for(const name of ['202609230001_security.sql','202609230002_course_writes.sql','202609230003_enhancements.sql','202609240002_dharma_name.sql','202609240003_admin_fixes.sql','202612080001_member_profile_update.sql']) await db.exec(await fs.readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
 await db.exec(`UPDATE users SET auth_user_id=CASE id WHEN 's1' THEN '${s1}'::uuid WHEN 's2' THEN '${s2}'::uuid ELSE '${admin}'::uuid END;
 INSERT INTO certificates(cert_no,user_id,course_id,member_no,student_name,birth_date,course_title,period,issued_at) VALUES('CERT-1','s1','c1','M1','홍길동','1965-03-12','Course','2026',CURRENT_DATE);
 INSERT INTO qa_posts(id,course_id,lecture_id,author_id,author_name,title,content,created_at) VALUES('q1','c1','l1','s1','홍길동','질문','내용','2026'),('q2','c1','l1','s2','김철수','질문','내용','2026');
 INSERT INTO qa_answers(id,post_id,author_id,author_name,content,created_at) VALUES('a1','q1','admin','관리자','답변','2026');
 INSERT INTO donation_receipts(id,user_id,name,phone,total_amount,last_issued_at) VALUES('r1',NULL,'홍길동','010-1111-1111',50000,CURRENT_DATE),('r2','s2','김철수','01033333333',10000,CURRENT_DATE);
 DELETE FROM lms_private.sms_outbox;
 INSERT INTO lms_private.sms_outbox(event_key,kind,payload,status) VALUES
  ('pending','answer_student','{"name":"홍길동","phone":"01011111111"}','pending'),
  ('sent','answer_student','{"name":"홍길동","phone":"01011111111"}','accepted'),
  ('other','answer_student','{"name":"김철수","phone":"01033333333"}','pending');`);
 const as=async(r,id='')=>{await db.exec(`RESET ROLE;${r==='postgres'?'':`SET ROLE ${r};`} SELECT set_config('request.jwt.claim.sub','${id}',false)`);};
 const call=(user,name,dharma,birth,phone)=>db.query(`SELECT public.update_member_profile($1,$2,$3,$4::date,$5) AS p`,[user,name,dharma,birth,phone]);
 const one=async sql=>{await as('postgres');return (await db.query(sql)).rows[0];};

 await t.test('member updates own profile and every copy follows',async()=>{
  await as('authenticated',s1);
  const {rows:[{p}]}=await call('s1',' 홍길순 ','원행','1966-04-05','010-9999-9999');
  assert.deepEqual([p.name,p.dharmaName,p.birthDate,p.phone,p.loginId],['홍길순','원행','1966-04-05','01099999999','s1']);
  assert.deepEqual(await one(`SELECT name,dharma_name,birth_date::text b,phone FROM users WHERE id='s1'`),{name:'홍길순',dharma_name:'원행',b:'1966-04-05',phone:'01099999999'});
  assert.deepEqual(await one(`SELECT student_name,dharma_name,birth_date::text b FROM certificates WHERE cert_no='CERT-1'`),{student_name:'홍길순',dharma_name:'원행',b:'1966-04-05'});
  assert.equal((await one(`SELECT author_name FROM qa_posts WHERE id='q1'`)).author_name,'홍길순');
  assert.equal((await one(`SELECT author_name FROM qa_posts WHERE id='q2'`)).author_name,'김철수','other members untouched');
  assert.deepEqual(await one(`SELECT user_id,name,phone FROM donation_receipts WHERE id='r1'`),{user_id:'s1',name:'홍길순',phone:'01099999999'},'receipt found by old phone is linked and updated');
  assert.equal((await one(`SELECT payload->>'phone' p FROM lms_private.sms_outbox WHERE event_key='pending'`)).p,'01099999999','pending SMS goes to new number');
  assert.equal((await one(`SELECT payload->>'phone' p FROM lms_private.sms_outbox WHERE event_key='sent'`)).p,'01011111111','sent history kept');
  assert.equal((await one(`SELECT payload->>'phone' p FROM lms_private.sms_outbox WHERE event_key='other'`)).p,'01033333333');
 });

 await t.test('member cannot edit another member; anon cannot call',async()=>{
  await as('authenticated',s1);
  await assert.rejects(call('s2','해커','','1970-01-01','01033333333'),/본인 정보만/);
  await as('anon');
  await assert.rejects(call('s1','x','','1970-01-01','01033333333'),/permission denied/);
  assert.equal((await one(`SELECT name FROM users WHERE id='s2'`)).name,'김철수');
 });

 await t.test('admin edits a member, including answer author name for own answers',async()=>{
  await as('authenticated',admin);
  const {rows:[{p}]}=await call('s2','김영희','','1971-02-03','01044444444');
  assert.equal(p.name,'김영희');
  assert.deepEqual(await one(`SELECT name,phone FROM donation_receipts WHERE id='r2'`),{name:'김영희',phone:'01044444444'});
  await as('authenticated',admin);
  await call('admin','교학처','','1980-01-01','01022222222');
  assert.equal((await one(`SELECT author_name FROM qa_answers WHERE id='a1'`)).author_name,'교학처');
 });

 await t.test('validation and duplicate phone block the change and nothing is half-saved',async()=>{
  await as('authenticated',s1);
  await assert.rejects(call('s1','홍길순','','1966-04-05','01044444444'),/다른 회원이 사용 중/);
  await assert.rejects(call('s1','','','1966-04-05','01099999999'),/이름/);
  await assert.rejects(call('s1','홍길순','','1899-12-31','01099999999'),/생년월일/);
  await assert.rejects(call('s1','홍길순','','2999-01-01','01099999999'),/생년월일/);
  await assert.rejects(call('s1','홍길순','','1966-04-05','12'),/휴대전화/);
  // 회원이 아닌 사람의 영수증이 그 번호를 쓰고 있으면 막고, 회원 정보도 바뀌지 않는다.
  await as('postgres');
  await db.exec(`INSERT INTO donation_receipts(id,user_id,name,phone,total_amount,last_issued_at) VALUES('r3',NULL,'비회원','01055555555',1000,CURRENT_DATE)`);
  await as('authenticated',s1);
  await assert.rejects(call('s1','바뀐이름','','1966-04-05','010-5555-5555'),/기부금 영수증 대장/);
  assert.deepEqual(await one(`SELECT name,phone FROM users WHERE id='s1'`),{name:'홍길순',phone:'01099999999'});
  assert.equal((await one(`SELECT student_name FROM certificates WHERE cert_no='CERT-1'`)).student_name,'홍길순');
 });
});

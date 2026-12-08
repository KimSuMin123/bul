-- 회원 정보 수정(회원 본인 또는 관리자): 이름·법명·생년월일·휴대전화를 바꾸고,
-- 같은 정보가 복사돼 저장된 곳까지 한 트랜잭션으로 함께 고친다. 하나라도 실패하면 전부 취소된다.
--   · certificates        : student_name, dharma_name, birth_date (자격증·진위 확인에 표시)
--   · qa_posts / qa_answers: author_name (질문 게시판 작성자 이름)
--   · donation_receipts   : name, phone (기부금 영수증 대장; 회원 연결 행 또는 예전 번호로 등록된 행)
--   · lms_private.sms_outbox: 아직 보내지 않은(pending/retry) 문자의 수신 번호·이름. 이미 보낸 기록은 그대로 둔다.
-- 아이디·회원번호·권한은 이 함수로 바꿀 수 없다.
CREATE OR REPLACE FUNCTION public.update_member_profile(p_user_id text, p_name text, p_dharma_name text, p_birth_date date, p_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,lms_private,pg_temp AS $$
DECLARE
 v_actor text := public.lms_user_id();
 v_old public.users%ROWTYPE;
 v_name text := btrim(coalesce(p_name, ''));
 v_dharma text := nullif(btrim(coalesce(p_dharma_name, '')), '');
 v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
 v_old_phone text;
 v_today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다.' USING ERRCODE = '42501'; END IF;
 IF p_user_id IS DISTINCT FROM v_actor AND NOT public.lms_is_admin() THEN
  RAISE EXCEPTION '본인 정보만 수정할 수 있습니다.' USING ERRCODE = '42501';
 END IF;

 SELECT * INTO v_old FROM public.users WHERE id = p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '회원을 찾을 수 없습니다.' USING ERRCODE = 'P0001'; END IF;

 IF v_name = '' OR char_length(v_name) > 100 THEN RAISE EXCEPTION '이름을 1~100자로 입력해 주세요.' USING ERRCODE = 'P0001'; END IF;
 IF char_length(coalesce(v_dharma, '')) > 50 THEN RAISE EXCEPTION '법명은 50자 이내로 입력해 주세요.' USING ERRCODE = 'P0001'; END IF;
 IF p_birth_date IS NULL OR p_birth_date < DATE '1900-01-01' OR p_birth_date > v_today THEN
  RAISE EXCEPTION '생년월일을 다시 확인해 주세요.' USING ERRCODE = 'P0001';
 END IF;
 IF v_phone !~ '^\d{9,15}$' THEN RAISE EXCEPTION '휴대전화 번호를 다시 확인해 주세요.' USING ERRCODE = 'P0001'; END IF;
 IF EXISTS (SELECT 1 FROM public.users WHERE id <> p_user_id AND regexp_replace(phone, '[^0-9]', '', 'g') = v_phone) THEN
  RAISE EXCEPTION '이미 다른 회원이 사용 중인 휴대전화 번호입니다.' USING ERRCODE = 'P0001';
 END IF;

 v_old_phone := regexp_replace(coalesce(v_old.phone, ''), '[^0-9]', '', 'g');

 UPDATE public.users SET name = v_name, dharma_name = v_dharma, birth_date = p_birth_date, phone = v_phone WHERE id = p_user_id;

 UPDATE public.certificates SET student_name = v_name, dharma_name = v_dharma, birth_date = p_birth_date WHERE user_id = p_user_id;
 UPDATE public.qa_posts SET author_name = v_name WHERE author_id = p_user_id;
 UPDATE public.qa_answers SET author_name = v_name WHERE author_id = p_user_id;

 -- 기부금 영수증 대장은 번호가 고유하다. 다른 사람의 영수증 행과 번호가 겹치면 대장이 꼬이지 않도록 저장을 막는다.
 IF to_regclass('public.donation_receipts') IS NOT NULL THEN
  IF v_phone <> v_old_phone AND (
     EXISTS (SELECT 1 FROM public.donation_receipts
             WHERE regexp_replace(phone, '[^0-9]', '', 'g') = v_phone
               AND user_id IS DISTINCT FROM p_user_id)
     OR (SELECT count(*) FROM public.donation_receipts
         WHERE user_id = p_user_id OR (user_id IS NULL AND regexp_replace(phone, '[^0-9]', '', 'g') = v_old_phone)) > 1) THEN
   RAISE EXCEPTION '기부금 영수증 대장에 같은 휴대전화 번호가 이미 있어 바꿀 수 없습니다. 교학처에 문의해 주세요.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.donation_receipts SET name = v_name, phone = v_phone, user_id = p_user_id
   WHERE user_id = p_user_id OR (user_id IS NULL AND regexp_replace(phone, '[^0-9]', '', 'g') = v_old_phone);
 END IF;

 IF to_regclass('lms_private.sms_outbox') IS NOT NULL AND v_old_phone <> '' THEN
  UPDATE lms_private.sms_outbox SET payload = payload || jsonb_build_object('name', v_name, 'phone', v_phone), updated_at = now()
   WHERE status IN ('pending', 'retry') AND payload->>'phone' = v_old_phone;
 END IF;

 RETURN (SELECT jsonb_build_object('id', id, 'loginId', coalesce(login_id, id), 'name', name, 'dharmaName', coalesce(dharma_name, ''),
   'birthDate', birth_date, 'phone', phone, 'memberNo', member_no, 'role', role, 'createdAt', created_at)
   FROM public.users WHERE id = p_user_id);
END $$;
REVOKE ALL ON FUNCTION public.update_member_profile(text, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_member_profile(text, text, text, date, text) TO authenticated;

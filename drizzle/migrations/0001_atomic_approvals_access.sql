-- Approval and access changes are transactions: their effects and audit entries either all commit, or none do.
create function public.commit_review(
  p_actor uuid, p_workspace uuid, p_decision uuid, p_status text, p_reason text,
  p_reserve jsonb default null
) returns text
language plpgsql security definer set search_path = public as $$
declare d public.decisions; a public.profiles; r public.app_role; w public.workspaces; before_effect jsonb; after_effect jsonb; delta integer;
begin
  select * into a from profiles where id = p_actor and workspace_id = p_workspace;
  select role into r from user_roles where user_id = p_actor and role in ('owner','risk_lead') order by role limit 1;
  select * into w from workspaces where id = p_workspace and not is_demo;
  if a.id is null or r is null or w.id is null then raise exception 'forbidden'; end if;
  select * into d from decisions where id = p_decision and workspace_id = p_workspace for update;
  if not found or d.status <> 'Submitted' then raise exception 'invalid_status'; end if;
  if d.maker_id = p_actor then raise exception 'same_person'; end if;
  if p_status not in ('Approved','Returned','Rejected') or length(btrim(p_reason)) < 3 then raise exception 'invalid_review'; end if;
  delta := case when d.rel then current_date - w.anchor_date else 0 end;
  -- Fix seed dates when a human acts. The guard checks the now-current snapshot.
  update decisions set status = p_status, checker_id = p_actor, checker_name = a.display_name,
    review_reason = p_reason, decided_at = now(), rel = false,
    snapshot_date = snapshot_date + delta,
    created_at = created_at + make_interval(days => delta), submitted_at = submitted_at + make_interval(days => delta)
  where id = d.id;
  if p_status = 'Approved' then
    if d.kind in ('reserve','limit','payout_delay') then
      if p_reserve is null then raise exception 'missing_effect'; end if;
      select to_jsonb(x) into before_effect from reserves x where merchant_id = d.merchant_id;
      insert into reserves(workspace_id,merchant_id,type,percentage,days_held,balance,payout_delay_days,monthly_sales_limit,updated_at)
        values (p_workspace,d.merchant_id,p_reserve->>'type',(p_reserve->>'percentage')::numeric,
          (p_reserve->>'days_held')::integer,(p_reserve->>'balance')::numeric,(p_reserve->>'payout_delay_days')::integer,
          (p_reserve->>'monthly_sales_limit')::numeric,now())
        on conflict(merchant_id) do update set type=excluded.type,percentage=excluded.percentage,days_held=excluded.days_held,
          balance=excluded.balance,payout_delay_days=excluded.payout_delay_days,monthly_sales_limit=excluded.monthly_sales_limit,updated_at=now();
      after_effect := p_reserve;
    elsif d.kind = 'close_account' then
      update merchants set status='closed' where id=d.merchant_id;
      after_effect := '{"merchant_status":"closed"}';
    elsif d.kind = 'dispute_reply' then
      if d.dispute_id is null then raise exception 'missing_dispute'; end if;
      update disputes set status=case when d.proposal->>'action'='accept_loss' then 'accepted' else 'ready_to_send' end,
        outcome=case when d.proposal->>'action'='accept_loss' then 'lost' else outcome end where id=d.dispute_id and merchant_id=d.merchant_id;
      after_effect := jsonb_build_object('dispute_action',d.proposal->>'action');
    elsif d.kind = 'score_override' then
      update score_results set override_band=d.proposal->>'band',override_reason=d.reason
      where id=(select id from score_results where merchant_id=d.merchant_id order by scored_on desc,id desc limit 1);
      after_effect := d.proposal;
    end if;
  end if;
  insert into audit_events(workspace_id,actor_id,actor_name,actor_role,action,entity,entity_id,merchant_id,before,after,reason)
    values(p_workspace,p_actor,a.display_name,r::text,'decision.'||lower(p_status),'decision',d.ref,d.merchant_id,
      jsonb_build_object('status',d.status,'effect',before_effect),jsonb_build_object('status',p_status,'effect',after_effect),p_reason);
  return d.ref;
end $$;
revoke execute on function public.commit_review(uuid,uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_review(uuid,uuid,uuid,text,text,jsonb) to service_role;

create function public.commit_access(p_actor uuid,p_email text,p_action text,p_role public.app_role default null)
returns void language plpgsql security definer set search_path=public as $$
declare a public.profiles; e public.allowed_emails;
begin
  select * into a from profiles where id=p_actor;
  if a.id is null or not has_role(p_actor,'owner') then raise exception 'forbidden'; end if;
  select * into e from allowed_emails where email=p_email for update;
  if e.email is null or e.role='owner' then raise exception 'invalid_entry'; end if;
  if p_action='role' then
    if p_role is null or p_role='owner' then raise exception 'invalid_role'; end if;
    update allowed_emails set role=p_role where email=p_email;
  elsif p_action='revoke' then
    update allowed_emails set revoked_at=now() where email=p_email;
  elsif p_action='restore' then
    update allowed_emails set revoked_at=null where email=p_email;
  else raise exception 'invalid_action'; end if;
  if e.user_id is not null then
    delete from user_roles where user_id=e.user_id and role<>'owner';
    if p_action='restore' or (p_action='role' and e.revoked_at is null) then
      insert into user_roles(user_id,role) values(e.user_id,case when p_action='role' then p_role else e.role end);
    end if;
  end if;
  insert into audit_events(workspace_id,actor_id,actor_name,actor_role,action,entity,entity_id,before,after)
    values(a.workspace_id,p_actor,a.display_name,'owner',case when p_action='revoke' then 'access.revoked' else 'access.role_changed' end,'access',p_email,
      jsonb_build_object('role',e.role,'revoked',e.revoked_at is not null),jsonb_build_object('role',coalesce(p_role,e.role),'revoked',p_action='revoke'));
end $$;
revoke execute on function public.commit_access(uuid,text,text,public.app_role) from public,anon,authenticated;
grant execute on function public.commit_access(uuid,text,text,public.app_role) to service_role;

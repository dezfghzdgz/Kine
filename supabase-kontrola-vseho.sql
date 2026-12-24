-- KONTROLA VŠEHO (jen čte - nic nemění, jde pustit kdykoli)
--
-- Supabase -> SQL Editor -> New query -> vlož celý soubor -> Run -> výsledek pošli (Export -> CSV).
-- Zjistí naráz:
--   A) které migrace v databázi chybí (a jaký soubor pustit)
--   B) místa, na která se podívat kvůli zabezpečení (totéž co supabase-kontrola-zabezpeceni.sql)
-- Vypisuje jen názvy tabulek, sloupců a pravidel - žádná data, hesla ani klíče.

with potreba(druh, nazev, soubor) as (
  values
    ('c','videos.is_ai_generated','supabase-migration-ai-content.sql'),
    ('t','ai_consents','supabase-migration-ai-data.sql'),
    ('t','ai_requests','supabase-migration-ai-data.sql'),
    ('t','ai_samples','supabase-migration-ai-data.sql'),
    ('c','ai_requests.kind','supabase-migration-ai-pro.sql'),
    ('c','ai_requests.seconds','supabase-migration-ai-pro.sql'),
    ('t','copyright_notices','supabase-migration-autorska-prava.sql'),
    ('c','channel_emotes.review_status','supabase-migration-bezpecnost-listopad.sql'),
    ('c','notifications.sender_id','supabase-migration-bezpecnost-listopad.sql'),
    ('c','views_log.view_slot','supabase-migration-bezpecnost-listopad.sql'),
    ('t','download_events','supabase-migration-bezpecnost-listopad.sql'),
    ('c','live_streams.app_ping_at','supabase-migration-bezpecnost-rijen.sql'),
    ('c','live_streams.cf_confirmed_at','supabase-migration-bezpecnost-rijen.sql'),
    ('c','notifications.type','supabase-migration-bezpecnost-rijen.sql'),
    ('f','vote_post_poll','supabase-migration-bezpecnost-rijen.sql'),
    ('c','profiles.brand_color','supabase-migration-brand-color.sql'),
    ('c','profiles.banner_url','supabase-migration-channel-customization.sql'),
    ('c','profiles.bio','supabase-migration-channel-customization.sql'),
    ('c','profiles.social_links','supabase-migration-channel-customization.sql'),
    ('c','profiles.trailer_video_id','supabase-migration-channel-trailer.sql'),
    ('c','comments.pinned','supabase-migration-chapters-moderation-watchlater.sql'),
    ('c','videos.chapters','supabase-migration-chapters-moderation-watchlater.sql'),
    ('c','live_chat_messages.meta','supabase-migration-chat-emoty.sql'),
    ('c','live_chat_messages.reply_to','supabase-migration-chat-emoty.sql'),
    ('c','live_chat_settings.emote_only','supabase-migration-chat-emoty.sql'),
    ('c','live_chat_settings.pinned','supabase-migration-chat-emoty.sql'),
    ('c','profiles.chat_color','supabase-migration-chat-emoty.sql'),
    ('t','channel_emotes','supabase-migration-chat-emoty.sql'),
    ('c','video_collaborators.status','supabase-migration-collab-invite.sql'),
    ('c','profiles.disable_shorts','supabase-migration-collab-rls-fix.sql'),
    ('c','videos.comments_disabled','supabase-migration-collab-rls-fix.sql'),
    ('c','videos.pending_collab_visibility','supabase-migration-collab-visibility.sql'),
    ('c','comment_reactions.type','supabase-migration-comment-dislikes.sql'),
    ('t','comment_reactions','supabase-migration-comment-likes.sql'),
    ('c','comments.parent_id','supabase-migration-comment-replies.sql'),
    ('c','profiles.content_preference','supabase-migration-content-preference.sql'),
    ('c','profiles.stripe_account_id','supabase-migration-creator-subscriptions.sql'),
    ('c','profiles.stripe_onboarding_complete','supabase-migration-creator-subscriptions.sql'),
    ('c','profiles.subscription_price_eur','supabase-migration-creator-subscriptions.sql'),
    ('c','profiles.subscription_stripe_price_id','supabase-migration-creator-subscriptions.sql'),
    ('t','channel_subscriptions','supabase-migration-creator-subscriptions.sql'),
    ('c','videos.custom_thumbnail','supabase-migration-custom-thumbnails.sql'),
    ('c','profiles.is_supporter','supabase-migration-donations.sql'),
    ('t','donations','supabase-migration-donations.sql'),
    ('c','videos.engagement','supabase-migration-doporucovani-vykon.sql'),
    ('c','views_log.device','supabase-migration-doporucovani-vykon.sql'),
    ('c','views_log.ip_address','supabase-migration-doporucovani-vykon.sql'),
    ('c','views_log.source','supabase-migration-doporucovani-vykon.sql'),
    ('c','watch_history.completed','supabase-migration-doporucovani-vykon.sql'),
    ('c','watch_history.progress_seconds','supabase-migration-doporucovani-vykon.sql'),
    ('f','creator_views_summary','supabase-migration-doporucovani-vykon.sql'),
    ('f','kine_prune_logs','supabase-migration-doporucovani-vykon.sql'),
    ('f','refresh_video_engagement','supabase-migration-doporucovani-vykon.sql'),
    ('t','login_attempt_ip_log','supabase-migration-doporucovani-vykon.sql'),
    ('t','downloads','supabase-migration-downloads.sql'),
    ('t','fan_wall','supabase-migration-fans.sql'),
    ('t','fan_wall_settings','supabase-migration-fans.sql'),
    ('c','videos.hashtags','supabase-migration-hashtags.sql'),
    ('t','hidden_channels','supabase-migration-hidden-content.sql'),
    ('t','hidden_videos','supabase-migration-hidden-content.sql'),
    ('c','profiles.plan','supabase-migration-kine-plus.sql'),
    ('c','profiles.plan_note','supabase-migration-kine-plus.sql'),
    ('c','profiles.plan_stripe_customer_id','supabase-migration-kine-plus.sql'),
    ('c','profiles.plan_stripe_subscription_id','supabase-migration-kine-plus.sql'),
    ('c','profiles.plan_until','supabase-migration-kine-plus.sql'),
    ('c','videos.clipped_by','supabase-migration-klipy.sql'),
    ('c','videos.clipped_from_video_id','supabase-migration-klipy.sql'),
    ('t','login_lockouts','supabase-migration-login-lockout.sql'),
    ('c','profiles.is_banned','supabase-migration-moderation-roles.sql'),
    ('c','profiles.is_shadow_banned','supabase-migration-moderation-roles.sql'),
    ('c','profiles.payouts_suspended','supabase-migration-moderation-roles.sql'),
    ('c','profiles.role','supabase-migration-moderation-roles.sql'),
    ('t','notifications','supabase-migration-notifications.sql'),
    ('c','profiles.badge_showcase','supabase-migration-odznaky-vlastni.sql'),
    ('c','profiles.badges_seen','supabase-migration-odznaky-vlastni.sql'),
    ('t','custom_badges','supabase-migration-odznaky-vlastni.sql'),
    ('t','profile_custom_badges','supabase-migration-odznaky-vlastni.sql'),
    ('t','profile_special_badges','supabase-migration-odznaky-vlastni.sql'),
    ('c','videos.video_segments','supabase-migration-placena-propagace.sql'),
    ('c','playlists.color','supabase-migration-playlist-customization.sql'),
    ('c','playlists.is_system','supabase-migration-playlist-customization.sql'),
    ('c','playlist_videos.position','supabase-migration-playlist-player.sql'),
    ('c','playlists.thumbnail_url','supabase-migration-playlist-player.sql'),
    ('t','playlist_videos','supabase-migration-playlists.sql'),
    ('t','playlists','supabase-migration-playlists.sql'),
    ('c','videos.signed_urls','supabase-migration-podepsane-adresy.sql'),
    ('c','live_chat_messages.kind','supabase-migration-podpory-kontrola.sql'),
    ('c','live_chat_messages.tip_amount_cents','supabase-migration-podpory-kontrola.sql'),
    ('c','live_chat_messages.tip_currency','supabase-migration-podpory-kontrola.sql'),
    ('c','live_streams.moderation_checked_at','supabase-migration-podpory-kontrola.sql'),
    ('c','live_streams.moderation_cleared_uid','supabase-migration-podpory-kontrola.sql'),
    ('c','live_streams.moderation_hidden_at','supabase-migration-podpory-kontrola.sql'),
    ('c','live_streams.moderation_strikes','supabase-migration-podpory-kontrola.sql'),
    ('c','profiles.live_tips_enabled','supabase-migration-podpory-kontrola.sql'),
    ('c','videos.artistic','supabase-migration-podpory-kontrola.sql'),
    ('c','videos.moderation_checked_at','supabase-migration-podpory-kontrola.sql'),
    ('c','videos.moderation_hold','supabase-migration-podpory-kontrola.sql'),
    ('c','videos.moderation_prev_visibility','supabase-migration-podpory-kontrola.sql'),
    ('c','videos.moderation_reason','supabase-migration-podpory-kontrola.sql'),
    ('t','content_flags','supabase-migration-podpory-kontrola.sql'),
    ('t','live_tips','supabase-migration-podpory-kontrola.sql'),
    ('c','playlists.saved_from','supabase-migration-post-reactions-playlist-visibility.sql'),
    ('c','playlists.visibility','supabase-migration-post-reactions-playlist-visibility.sql'),
    ('t','post_reactions','supabase-migration-post-reactions-playlist-visibility.sql'),
    ('c','comments.image_url','supabase-migration-posts.sql'),
    ('c','comments.post_id','supabase-migration-posts.sql'),
    ('t','post_votes','supabase-migration-posts.sql'),
    ('t','posts','supabase-migration-posts.sql'),
    ('c','posts.edited_at','supabase-migration-posty-ankety.sql'),
    ('c','posts.image_urls','supabase-migration-posty-ankety.sql'),
    ('c','posts.notified_at','supabase-migration-posty-ankety.sql'),
    ('c','posts.pinned_at','supabase-migration-posty-ankety.sql'),
    ('c','posts.poll_ends_at','supabase-migration-posty-ankety.sql'),
    ('c','posts.video_id','supabase-migration-posty-ankety.sql'),
    ('c','profiles.live_seconds','supabase-migration-posty-ankety.sql'),
    ('f','add_live_seconds','supabase-migration-posty-ankety.sql'),
    ('c','profiles.agreed_to_rules','supabase-migration-privacy-fixes.sql'),
    ('c','profiles.is_admin','supabase-migration-privacy-fixes.sql'),
    ('c','profiles.partner_status','supabase-migration-privacy-fixes.sql'),
    ('c','profiles.revenue_share_manual','supabase-migration-privacy-fixes.sql'),
    ('c','profiles.revenue_share_note','supabase-migration-privacy-fixes.sql'),
    ('c','profiles.revenue_share_percent','supabase-migration-privacy-fixes.sql'),
    ('f','moderation_flags','supabase-migration-privacy-fixes.sql'),
    ('f','my_account','supabase-migration-privacy-fixes.sql'),
    ('c','live_streams.game','supabase-migration-push-hry-naklady.sql'),
    ('c','notifications.pushed_at','supabase-migration-push-hry-naklady.sql'),
    ('f','game_follower_count','supabase-migration-push-hry-naklady.sql'),
    ('f','kine_admin_usage','supabase-migration-push-hry-naklady.sql'),
    ('t','game_follows','supabase-migration-push-hry-naklady.sql'),
    ('t','push_settings','supabase-migration-push-hry-naklady.sql'),
    ('t','push_subscriptions','supabase-migration-push-hry-naklady.sql'),
    ('c','profiles.rating_mode','supabase-migration-rating-system.sql'),
    ('c','video_reactions.score','supabase-migration-rating-system.sql'),
    ('t','reports','supabase-migration-reports.sql'),
    ('f','increment_video_views','supabase-migration-revenue-share.sql'),
    ('c','profiles.agreed_to_rules_at','supabase-migration-rules-agreement.sql'),
    ('c','comments.timestamp_seconds','supabase-migration-scene-comments.sql'),
    ('c','comments.hearted_by_creator','supabase-migration-srdicko.sql'),
    ('c','posts.members_only','supabase-migration-statistiky-prispevky-zamky.sql'),
    ('f','live_session_sample','supabase-migration-statistiky-prispevky-zamky.sql'),
    ('f','members_only_post_count','supabase-migration-statistiky-prispevky-zamky.sql'),
    ('t','kine_user_locks','supabase-migration-statistiky-prispevky-zamky.sql'),
    ('t','live_sessions','supabase-migration-statistiky-prispevky-zamky.sql'),
    ('c','subscriptions.notify_new_videos','supabase-migration-subscription-notifications.sql'),
    ('t','subscriptions','supabase-migration-subscriptions.sql'),
    ('c','live_tips.hidden_at','supabase-migration-super-diky.sql'),
    ('c','live_tips.video_id','supabase-migration-super-diky.sql'),
    ('t','trust_rating_snapshots','supabase-migration-trust-rating-history.sql'),
    ('f','creator_video_progress','supabase-migration-udrzeni.sql'),
    ('c','videos.category','supabase-migration-upload-wizard.sql'),
    ('c','videos.has_paid_promotion','supabase-migration-upload-wizard.sql'),
    ('c','videos.is_premiere','supabase-migration-upload-wizard.sql'),
    ('c','videos.language','supabase-migration-upload-wizard.sql'),
    ('c','videos.visibility','supabase-migration-upload-wizard.sql'),
    ('c','profiles.username_exempt','supabase-migration-username-rules.sql'),
    ('c','profiles.verification_tier','supabase-migration-verification-system.sql'),
    ('c','videos.captions','supabase-migration-verification-system.sql'),
    ('t','verification_requests','supabase-migration-verification-system.sql'),
    ('t','video_collaborators','supabase-migration-video-collaborators.sql'),
    ('c','videos.made_for_kids','supabase-migration-video-details.sql'),
    ('c','videos.scheduled_at','supabase-migration-video-details.sql'),
    ('c','videos.height','supabase-migration-video-dimensions.sql'),
    ('c','videos.width','supabase-migration-video-dimensions.sql'),
    ('f','creator_unique_viewers','supabase-migration-view-sources.sql'),
    ('f','creator_video_stats','supabase-migration-view-sources.sql'),
    ('c','profiles.viewer_type','supabase-migration-viewer-type.sql'),
    ('t','views_log','supabase-migration-views-log.sql'),
    ('f','search_creators','supabase-migration-vyhledavani.sql'),
    ('f','search_videos','supabase-migration-vyhledavani.sql'),
    ('t','watch_history','supabase-migration-watch-history.sql'),
    ('c','live_inputs.disabled_at','supabase-migration-zabezpeceni-a-limity.sql'),
    ('c','live_inputs.disabled_reason','supabase-migration-zabezpeceni-a-limity.sql'),
    ('c','live_inputs.disabled_until','supabase-migration-zabezpeceni-a-limity.sql'),
    ('f','kine_upload_usage','supabase-migration-zabezpeceni-a-limity.sql'),
    ('t','cloudflare_cleanup','supabase-migration-zabezpeceni-a-limity.sql'),
    ('t','deleted_videos_log','supabase-migration-zabezpeceni-a-limity.sql'),
    ('t','upload_tickets','supabase-migration-zabezpeceni-a-limity.sql'),
    ('t','client_errors','supabase-migration-zarizeni-a-chyby.sql'),
    ('c','live_streams.recording_visibility','supabase-migration-zive-2.sql'),
    ('c','videos.live_room','supabase-migration-zive-2.sql'),
    ('c','videos.live_started_at','supabase-migration-zive-2.sql'),
    ('t','channel_moderators','supabase-migration-zive-2.sql'),
    ('t','live_chat_bans','supabase-migration-zive-2.sql'),
    ('t','live_chat_settings','supabase-migration-zive-2.sql'),
    ('c','live_streams.thumbnail_url','supabase-migration-zive-3.sql'),
    ('c','live_streams.app_stopped_at','supabase-migration-zive-odznaky.sql'),
    ('c','live_streams.stopped_video_uid','supabase-migration-zive-odznaky.sql'),
    ('c','live_streams.raid_at','supabase-migration-zive-raid-plan-ankety.sql'),
    ('c','live_streams.raid_to','supabase-migration-zive-raid-plan-ankety.sql'),
    ('f','live_poll_counts','supabase-migration-zive-raid-plan-ankety.sql'),
    ('t','live_poll_votes','supabase-migration-zive-raid-plan-ankety.sql'),
    ('t','live_polls','supabase-migration-zive-raid-plan-ankety.sql'),
    ('t','live_raids','supabase-migration-zive-raid-plan-ankety.sql'),
    ('t','live_reminders','supabase-migration-zive-raid-plan-ankety.sql'),
    ('t','live_schedules','supabase-migration-zive-raid-plan-ankety.sql'),
    ('c','videos.auto_captions','supabase-migration-zive-vysilani.sql'),
    ('c','videos.subscribers_notified_at','supabase-migration-zive-vysilani.sql'),
    ('t','live_chat_messages','supabase-migration-zive-vysilani.sql'),
    ('t','live_inputs','supabase-migration-zive-vysilani.sql'),
    ('t','live_streams','supabase-migration-zive-vysilani.sql'),
    ('t','sound_library','supabase-migration-zvuky.sql'),
    ('t','comments','supabase-schema.sql'),
    ('t','profiles','supabase-schema.sql'),
    ('t','video_reactions','supabase-schema.sql'),
    ('t','videos','supabase-schema.sql')
),
chybi as (
  select p.* from potreba p
   where (p.druh = 't' and to_regclass('public.' || p.nazev) is null)
      or (p.druh = 'c' and not exists (select 1 from information_schema.columns c
            where c.table_schema = 'public' and c.table_name = split_part(p.nazev, '.', 1) and c.column_name = split_part(p.nazev, '.', 2)))
      or (p.druh = 'f' and not exists (select 1 from pg_proc f join pg_namespace n on n.oid = f.pronamespace
            where n.nspname = 'public' and f.proname = p.nazev))
),
zabezpeceni as (
select '1 tabulka bez RLS' as nalez, c.relname::text as kde, '' as podrobnosti
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity

union all
select '2 RLS bez pravidel (jen server)', c.relname::text, ''
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
   and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)

union all
select '3 zápis povolený komukoli', p.tablename::text, p.policyname || ' (' || p.cmd || ', role: ' || array_to_string(p.roles, ',') || ')'
  from pg_policies p
 where p.schemaname in ('public', 'storage') and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
   and (coalesce(p.qual, 'true') = 'true') and (coalesce(p.with_check, 'true') = 'true')

union all
select '4 security definer bez search_path', pr.proname::text, pg_get_function_identity_arguments(pr.oid)
  from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace
 where n.nspname = 'public' and pr.prosecdef
   and not exists (select 1 from unnest(coalesce(pr.proconfig, '{}'::text[])) cfg where cfg like 'search_path=%')

union all
select '5 veřejný bucket', b.id::text, 'limit: ' || coalesce(b.file_size_limit::text, 'žádný') || ', typy: ' || coalesce(array_to_string(b.allowed_mime_types, ','), 'jakékoli')
  from storage.buckets b where b.public

union all
select '6 pohled obchází RLS', c.relname::text, ''
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'v'
   and not coalesce((select option_value = 'true' from pg_options_to_table(c.reloptions) where option_name = 'security_invoker'), false)
)
select '0 souhrn' as nalez, case when count(*) = 0 then 'žádná migrace nechybí' else 'chybí něco z ' || count(distinct soubor) || ' migrací' end as kde, '' as podrobnosti from chybi
union all
select 'A chybí migrace', soubor, string_agg(nazev, ', ' order by nazev) from chybi group by soubor
union all
select 'B ' || nalez, kde, podrobnosti from zabezpeceni
order by 1, 2;

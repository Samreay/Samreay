-- Cosmic Coding | one row per session. All daily exports from launch.
WITH raw AS (
 SELECT event_date, event_timestamp AS ts, batch_page_id, batch_ordering_id, batch_event_index,
 user_pseudo_id AS uid,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='ga_session_id') AS sid,
 device.category AS device,
 session_traffic_source_last_click.cross_channel_campaign.default_channel_group AS channel,
 (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key='session_engaged') AS engaged,
 event_name AS event,
 REGEXP_EXTRACT((SELECT value.string_value FROM UNNEST(event_params) WHERE key='page_location'),r'^https?://[^/]+(/[^?#]*)') AS path,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='review_id') AS book,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='book_platform') AS platform,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='link_position') AS position,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='review_words') AS review_words,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='review_active_seconds') AS active_seconds,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='question') AS question,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='map_tracking') AS map_tracking,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='map_node') AS map_node,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='answer') AS answer,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='next_question') AS next_question,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='discovery_source') AS discovery_source,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='placement') AS placement,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='step_number') AS step,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='home_book_title') AS home_book_title,
 (SELECT value.int_value FROM UNNEST(event_params) WHERE key='book_volume') AS book_volume,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='artist_id') AS artist_id,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='artist_name') AS artist_name,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='artist_platform') AS artist_platform,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='page_title') AS title,
 (SELECT REGEXP_EXTRACT(value.string_value,r'^https?://([^?#]+)') FROM UNNEST(event_params) WHERE key='link_url') AS destination
 FROM `cosmic-coding-analytics.analytics_350461274.events_*`
 WHERE _TABLE_SUFFIX BETWEEN '20261221' AND '20991231'
 AND stream_id='16570575905' AND device.web_info.hostname IN ('cosmiccoding.com.au','www.cosmiccoding.com.au')
), ordered AS (
 SELECT *, MIN(event_date) OVER (PARTITION BY uid) AS first_day,
   DIV(ts - MIN(ts) OVER (PARTITION BY uid,sid),1000) AS ms,
   -- A document number only has meaning within this session. Keep separate reloads
   -- and tabs, even if they open the same review. Never export the raw page ID.
   IF(batch_page_id IS NULL, NULL, DENSE_RANK() OVER (PARTITION BY uid,sid ORDER BY batch_page_id)) AS doc,
   COUNTIF(event='page_view') OVER (PARTITION BY uid,sid) AS raw_views,
   event='page_view' AND batch_page_id IS NOT NULL AND path IS NOT NULL AND
     ROW_NUMBER() OVER (PARTITION BY uid,sid,event,batch_page_id,path ORDER BY ts,batch_ordering_id,batch_event_index)>1 AS repeated_view
 FROM raw WHERE uid IS NOT NULL AND sid IS NOT NULL
), timed AS (
 SELECT *, ms - LAG(ms) OVER (PARTITION BY uid,sid,event ORDER BY ts,batch_page_id,batch_ordering_id,batch_event_index) AS gap_ms
 FROM ordered WHERE NOT repeated_view
), sessions AS (
 SELECT first_day, uid, sid, MIN(ts) AS started, MIN(event_date) AS day,
 MAX(device) AS device, COALESCE(MAX(channel),'Unknown') AS channel,
 COUNTIF(engaged='1')>0 AS engaged, COUNT(*) AS events, MAX(raw_views) AS raw_views,
 COUNTIF(event='page_view') AS views,
 COUNTIF(event='page_view' AND gap_ms<1000) AS rapid_views,
 COUNTIF(event='flowchart_step') AS answers,
 COUNTIF(event='flowchart_step' AND gap_ms<400) AS rapid_answers,
 COUNT(DISTINCT IF(event='flowchart_step',question,NULL)) AS questions,
 COUNT(DISTINCT IF(event='page_view' AND REGEXP_CONTAINS(path,r'^/reviews/[^/]+/?$') AND book IS NOT NULL,path,NULL)) AS titles,
 COUNTIF(event IN ('review_interaction','review_engaged','review_outbound_click')) AS interactions,
 TO_JSON_STRING(ARRAY_AGG(STRUCT(ms,event,path,doc,book,platform,position,question,answer,step,next_question,discovery_source,placement,
 artist_id,artist_name,artist_platform,home_book_title,book_volume,review_words,active_seconds,map_tracking,map_node,
 -- Keep visits before the home page cover tracking rollout out of its denominator.
 IF(event='page_view' AND path='/' AND ts >= UNIX_MICROS(TIMESTAMP '2026-12-22 00:58:51+00'), TRUE, NULL) AS home_tracked,
 IF(event='page_view' AND REGEXP_CONTAINS(path,r'^/(blogs|tutorials)/[^/]+'),title,NULL) AS title,
 IF(event='click' AND path IN ('/artists','/artists/'),destination,NULL) AS destination)
 ORDER BY ts, batch_page_id, batch_ordering_id, batch_event_index,event)) AS journey
 FROM timed GROUP BY first_day,uid,sid
), scored AS (
 SELECT *, ARRAY(
   SELECT signal FROM UNNEST([
     STRUCT('rapid_pages' AS reason, IF(views>=20 AND rapid_views>=0.75*(views-1),3,0) AS points),
     STRUCT('rapid_answers',IF(answers>=12 AND rapid_answers>=0.75*(answers-1),3,0)),
     STRUCT('catalogue_scan',IF(titles>=25 AND interactions=0,3,0)),
     STRUCT('inactive_volume',IF(views>=100 AND interactions=0 AND answers=0,3,0)),
     STRUCT('quiz_loops',IF(answers>=200 AND questions>0 AND questions*3<=answers,3,0)),
     STRUCT('high_volume',IF(views>=100,1,0))
   ]) signal WHERE signal.points>0 ORDER BY signal.reason
 ) AS signals
 FROM sessions
)
-- A flag is a review aid. Preserve every session and the evidence behind its score.
SELECT day, DENSE_RANK() OVER (ORDER BY first_day,uid) AS browser_no,
 device,channel,engaged,events,raw_views,journey,
 COALESCE((SELECT SUM(points) FROM UNNEST(signals)),0) AS score,
 TO_JSON_STRING(ARRAY(SELECT reason FROM UNNEST(signals))) AS reasons
FROM scored ORDER BY day,browser_no,started,sid

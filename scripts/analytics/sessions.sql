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
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='question') AS question,
 (SELECT value.string_value FROM UNNEST(event_params) WHERE key='answer') AS answer,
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
 SELECT *, MIN(event_date) OVER (PARTITION BY uid) AS first_day, DIV(ts - MIN(ts) OVER (PARTITION BY uid,sid),1000) AS ms
 FROM raw WHERE uid IS NOT NULL AND sid IS NOT NULL
)
-- Number browsers in first-seen order so later months do not renumber earlier files.
SELECT MIN(event_date) AS day, DENSE_RANK() OVER (ORDER BY first_day, uid) AS browser_no,
 MAX(device) AS device, COALESCE(MAX(channel),'Unknown') AS channel,
 COUNTIF(engaged='1')>0 AS engaged, COUNT(*) AS events,
 TO_JSON_STRING(ARRAY_AGG(STRUCT(ms,event,path,book,platform,position,question,answer,step,artist_id,artist_name,artist_platform,
 home_book_title,book_volume,
 -- Keep visits before the home page cover tracking rollout out of its denominator.
 IF(event='page_view' AND path='/' AND ts >= UNIX_MICROS(TIMESTAMP '2026-12-22 00:58:51+00'), TRUE, NULL) AS home_tracked,
 IF(event='page_view' AND REGEXP_CONTAINS(path,r'^/(blogs|tutorials)/[^/]+'),title,NULL) AS title,
 IF(event='click' AND path IN ('/artists','/artists/'),destination,NULL) AS destination)
 ORDER BY ts, batch_page_id, batch_ordering_id, batch_event_index,event)) AS journey
FROM ordered GROUP BY first_day,uid,sid ORDER BY day,browser_no,MIN(ts),sid

-- The readings both feeds already carry and the site did not keep (2026-12-08).
--
-- From Apple Health, through the Health Auto Export webhook: the watch's nightly breathing
-- disturbances, the walking heart rate average, cardio recovery, time in daylight, and the four
-- gait readings (speed, step length, asymmetry, double support).
ALTER TABLE health_metrics ADD COLUMN breathing_disturbances REAL;
ALTER TABLE health_metrics ADD COLUMN walking_hr_avg REAL;
ALTER TABLE health_metrics ADD COLUMN cardio_recovery_bpm REAL;
ALTER TABLE health_metrics ADD COLUMN daylight_min REAL;
ALTER TABLE health_metrics ADD COLUMN walking_speed_mph REAL;
ALTER TABLE health_metrics ADD COLUMN walking_step_length_in REAL;
ALTER TABLE health_metrics ADD COLUMN walking_asymmetry_pct REAL;
ALTER TABLE health_metrics ADD COLUMN walking_double_support_pct REAL;
-- From Whoop. The recovery record's own resting heart rate and HRV: Whoop's HRV is RMSSD, Apple's
-- (journal_entries.hrv) is SDNN, so the two are different statistics and never share a column.
ALTER TABLE health_metrics ADD COLUMN whoop_rhr REAL;
ALTER TABLE health_metrics ADD COLUMN whoop_hrv_ms REAL;
-- The sleep record: what Whoop says the night needed (the total, and its baseline, debt and
-- strain parts), time in bed, disturbances and sleep cycles, and the day's nap.
ALTER TABLE health_metrics ADD COLUMN sleep_need_min INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_need_baseline_min INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_debt_min INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_need_strain_min INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_in_bed_min INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_disturbances INTEGER;
ALTER TABLE health_metrics ADD COLUMN sleep_cycles INTEGER;
ALTER TABLE health_metrics ADD COLUMN nap_min INTEGER;
-- The cycle record (wake to wake, filed on the day it started, like strain): steps (in Whoop's
-- API since 2026-09-23), the day's energy, and its average and maximum heart rate.
ALTER TABLE health_metrics ADD COLUMN whoop_steps INTEGER;
ALTER TABLE health_metrics ADD COLUMN whoop_kcal REAL;
ALTER TABLE health_metrics ADD COLUMN day_avg_hr INTEGER;
ALTER TABLE health_metrics ADD COLUMN day_max_hr INTEGER;
-- A session's climb, from either source's workout record.
ALTER TABLE workouts ADD COLUMN elevation_gain_ft REAL;

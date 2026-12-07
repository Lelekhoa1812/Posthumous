/** Atomic acquire: pick least-loaded ready key, ZADD pace, INCR inflight. */
export const ACQUIRE_LUA = `
local ns = ARGV[1]
local provider = ARGV[2]
local model = ARGV[3]
local rpm = tonumber(ARGV[4])
local now = tonumber(ARGV[5])
local window = 60
local n = tonumber(ARGV[6])
local base = 6
local best_fp = nil
local best_inflight = 999999
local best_pace = 999999
local soonest = nil

for i = 1, n do
  local fp = ARGV[base + i]  -- ARGV[7].. after count ARGV[6]
  local bad_key = 'rt:' .. ns .. ':' .. provider .. ':bad:' .. fp
  if redis.call('EXISTS', bad_key) == 0 then
    local cool_key = 'rt:' .. ns .. ':' .. provider .. ':cool:' .. fp .. ':' .. model
    local cool_until = tonumber(redis.call('GET', cool_key) or '0')
    local pace_key = 'rt:' .. ns .. ':' .. provider .. ':pace:' .. fp
  local shared = ARGV[base + n + 1]
  if shared == '1' then
    pace_key = 'rt:' .. ns .. ':' .. provider .. ':pace:shared'
  end
    redis.call('ZREMRANGEBYSCORE', pace_key, '-inf', now - window * 1000)
    local pace_count = redis.call('ZCARD', pace_key)
    local ready_at = cool_until
    if pace_count >= rpm then
      local oldest = redis.call('ZRANGE', pace_key, 0, 0, 'WITHSCORES')
      if oldest[2] then
        local pace_ready = tonumber(oldest[2]) + window * 1000
        if pace_ready > ready_at then ready_at = pace_ready end
      end
    end
    if ready_at <= now then
      local inflight_key = 'rt:' .. ns .. ':' .. provider .. ':inflight:' .. fp
      local inflight = tonumber(redis.call('GET', inflight_key) or '0')
      if inflight < best_inflight or (inflight == best_inflight and pace_count < best_pace) then
        best_fp = fp
        best_inflight = inflight
        best_pace = pace_count
      end
    else
      if soonest == nil or ready_at < soonest then soonest = ready_at end
    end
  end
end

if best_fp == nil then
  if soonest == nil then soonest = now + 60000 end
  return {0, tostring(soonest)}
end

local pace_key = 'rt:' .. ns .. ':' .. provider .. ':pace:' .. best_fp
if ARGV[base + n + 1] == '1' then
  pace_key = 'rt:' .. ns .. ':' .. provider .. ':pace:shared'
end
local seq_key = 'rt:' .. ns .. ':' .. provider .. ':seq'
local seq = redis.call('INCR', seq_key)
redis.call('EXPIRE', seq_key, 120)
redis.call('ZADD', pace_key, now, now .. ':' .. best_fp .. ':' .. seq)
redis.call('EXPIRE', pace_key, 120)
local inflight_key = 'rt:' .. ns .. ':' .. provider .. ':inflight:' .. best_fp
redis.call('INCR', inflight_key)
redis.call('EXPIRE', inflight_key, 300)
return {1, best_fp}
`;
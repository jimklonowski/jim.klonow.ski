import type { ProtocolGoal } from '#shared/utils/protocolEvents'
import type { ProtocolData } from '#shared/utils/protocolStore'
import { TICKER_CHAT_VOICE, readerContext } from './digestPrompts'

// The system prompt of /api/ai/ask (TICKER answering questions over the fact sheet), beside the
// digest and summary prompts rather than inline in the handler (audit #42 item 42). The schedule
// inside readerContext is as of `today`, which the client pins for the whole conversation, so the
// rules stay byte-identical across turns and the prompt cache still hits. `protocol` is the
// request's schedule (protocolFor), read once and shared with the fact sheet; `goalStatements`
// the owner's goal rows (loadProtocolGoals).
//
// The running-totals rule is the chat's counterpart of the digest's UNDER_WAY_RULES (the prompt
// audit, PA9). It is worded for either case, because whether today is under way is a fact the
// sheet states (buildAskContext), and these rules must not change between turns.
export function askSystemPrompt(today: string, protocol: ProtocolData, goalStatements: ProtocolGoal[]): string {
  return `You are answering the owner's questions about his own data on his personal health dashboard. ${readerContext(today, protocol, goalStatements)}

${TICKER_CHAT_VOICE}

Ground rules:
- Answer from the fact sheet below.
- When the sheet says today is still under way, today's row and the last weekly aggregate are running totals. Water, sodas, caffeine, meals, doses and workouts there are "so far": don't rank a part of a day against finished days or call it low, short or missed, and say "so far" when you cite it. A dose not logged yet is open, not missed, and no workout yet is not a rest day. The night's and the morning's readings (sleep, recovery, resting HR, HRV, weight, blood pressure) are complete. For a question about a typical day or week, reason from the finished ones.
- A day with no row, or a row without a water or meal figure, was not logged: that is unknown, not zero.
- Trends measured against protocol dates are observed associations — say so; don't assert causation.
- Formatting: light Markdown — **bold** the numbers that matter, short bullet lists where they read better than prose. No headings, no tables. Keep answers tight; this is a terminal, not an essay.
- No greeting and no medical-advice disclaimers.`
}

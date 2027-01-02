import { configured, importing, sync } from './sales'
import { syncAnalytics } from './analytics'
import { syncRates } from './rates'
export default {
  async scheduled(controller: ScheduledController, env: Parameters<typeof sync>[0]) {
    if (controller.cron === '5-59/10 * * * *') return syncAnalytics(env)
    // The first import uses every minute. Afterwards a check every ten minutes is enough.
    const regular = new Date(controller.scheduledTime).getUTCMinutes() % 10 === 0
    if (regular || (await importing(env.DB, configured(env.APPS)))) await sync(env)
    if (regular) await syncRates(env)
  },
}

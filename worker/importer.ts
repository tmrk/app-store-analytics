import { configured, requested, sync } from './sales'
import { syncAnalytics } from './analytics'
import { syncRates } from './rates'
export default {
  async scheduled(controller: ScheduledController, env: Parameters<typeof sync>[0]) {
    if (controller.cron === '5-59/10 * * * *') return syncAnalytics(env)
    // The first import uses every minute. Later checks need only half of them.
    if (new Date(controller.scheduledTime).getUTCMinutes() % 2) {
      if ((await requested(env.DB, configured(env.APPS))) < 365) await sync(env)
      return
    }
    await sync(env)
    await syncRates(env)
  },
}

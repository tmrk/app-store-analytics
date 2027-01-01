import { sync } from './sales'
import { syncAnalytics } from './analytics'
import { syncRates } from './rates'
export default {
  async scheduled(controller: ScheduledController, env: Parameters<typeof sync>[0]) {
    if (controller.cron === '*/2 * * * *') {
      await sync(env)
      await syncRates(env)
    } else if (controller.cron === '5-59/10 * * * *') await syncAnalytics(env)
  },
}

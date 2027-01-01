import { sync } from './sales'
import { syncAnalytics } from './analytics'
export default {
  async scheduled(controller: ScheduledController, env: Parameters<typeof sync>[0]) {
    if (controller.cron === '*/10 * * * *') await sync(env)
    else if (controller.cron === '5-59/10 * * * *') await syncAnalytics(env)
  },
}

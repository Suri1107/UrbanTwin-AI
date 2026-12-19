/* global self */
// Notification clicks return to the app. No request interception or account caching.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/workspace?view=alerts"));
});

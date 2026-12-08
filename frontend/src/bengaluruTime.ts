const zone = "Asia/Kolkata";
const display = new Intl.DateTimeFormat("en-IN", {
  timeZone: zone,
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
});

export function bengaluruTime(instant: string) {
  return display.format(new Date(instant)) + " IST";
}

const calendar = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function modelTime(utc: string) {
  // Provider hour keys have no suffix and are explicitly UTC.
  const parts = Object.fromEntries(
    calendar.formatToParts(new Date(utc + "Z")).map((p) => [p.type, p.value]),
  );
  return {
    utc,
    day: [parts.year, parts.month, parts.day].join("-"),
    hour: parts.hour + ":" + parts.minute,
  };
}

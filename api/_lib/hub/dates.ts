const TAIPEI = 'Asia/Taipei';

export function taipeiToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: TAIPEI });
}

export function taipeiTomorrow(): string {
  return addDays(taipeiToday(), 1);
}

export function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, day + days);
  return new Date(utc).toISOString().slice(0, 10);
}

export function eachNight(checkIn: string, checkOut: string): string[] {
  const nights: string[] = [];
  let cursor = checkIn;
  while (cursor < checkOut) {
    nights.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return nights;
}

export function nightCount(checkIn: string, checkOut: string): number {
  return eachNight(checkIn, checkOut).length;
}

export function weekdayInTaipei(dateStr: string): number {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 4, 0, 0)).getUTCDay();
}

/** Motel rule: Sun–Thu weekday, Fri–Sat weekend. */
export function isWeekendNight(dateStr: string): boolean {
  const day = weekdayInTaipei(dateStr);
  return day === 5 || day === 6;
}

export function toSqlDateTime(dateStr: string): string {
  return `${dateStr} 00:00:00`;
}

export function dateFromDb(value: Date | string): string {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  return value.toLocaleDateString('en-CA', { timeZone: TAIPEI });
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

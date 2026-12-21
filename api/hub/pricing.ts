import { isWeekendNight } from './dates.js';

export type PriceRoom = {
  price: string | number;
  weekendPrice?: string | number | null;
};

export type PriceAvailability = {
  weekdayPrice?: string | number | null;
  weekendPrice?: string | number | null;
  isHolidayOverride?: boolean | null;
};

export function nightlyRate(
  room: PriceRoom,
  availability: PriceAvailability | null | undefined,
  dateStr: string,
): number {
  const autoWeekend = isWeekendNight(dateStr);
  const override = availability?.isHolidayOverride;
  const useWeekend = override === true ? true : override === false ? false : autoWeekend;

  if (useWeekend) {
    const weekend = availability?.weekendPrice ?? room.weekendPrice ?? room.price;
    return Number(weekend);
  }

  const weekday = availability?.weekdayPrice ?? room.price;
  return Number(weekday);
}

export function stayTotal(
  room: PriceRoom,
  availabilityByDate: Map<string, PriceAvailability>,
  nights: string[],
  quantity: number,
): { nightly: Array<{ date: string; rate: number }>; total: number } {
  const nightly = nights.map(date => ({
    date,
    rate: nightlyRate(room, availabilityByDate.get(date), date),
  }));
  const total = nightly.reduce((sum, item) => sum + item.rate, 0) * quantity;
  return { nightly, total };
}

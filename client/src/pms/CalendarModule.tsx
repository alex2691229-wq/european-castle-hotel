import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import {
  addDays,
  cellTone,
  datesInRange,
  effectiveNightlyRate,
  formatDateLabel,
  isWeekendNight,
  money,
  parseJsonList,
  taipeiToday,
  weekdayLabel,
} from "./lib";
import { Field, Modal, PmsButton, PmsCard, Toggle, inputClass } from "./ui";

type CellRef = { roomTypeId: number; date: string };

export default function CalendarModule() {
  const today = taipeiToday();
  const [startDate, setStartDate] = useState(today);
  const [days, setDays] = useState(7);
  const [selected, setSelected] = useState<CellRef | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const calendar = trpc.roomAvailability.getCalendar.useQuery(
    { startDate, days },
    { placeholderData: previous => previous },
  );
  const utils = trpc.useUtils();

  const refresh = async () => {
    await Promise.all([
      calendar.refetch(),
      utils.roomAvailability.getQuickClose.invalidate(),
    ]);
  };

  const dates = useMemo(() => Array.from({ length: days }, (_, index) => addDays(startDate, index)), [startDate, days]);
  const rooms = (calendar.data?.rooms || []).filter(room => room.isActive);
  const selectedRoom = rooms.find(room => room.roomTypeId === selected?.roomTypeId);
  const selectedCell = selectedRoom?.dates.find(item => item.date === selected?.date);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">房態與房價日曆</h2>
          <p className="mt-1 text-sm text-slate-500">點選任一格即可開房、關房、調整配額與當日房價。</p>
        </div>
        <PmsButton onClick={() => setBulkOpen(true)}>批量設定</PmsButton>
      </div>

      <PmsCard className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <PmsButton variant="secondary" onClick={() => setStartDate(addDays(startDate, -days))}>上一段</PmsButton>
          <PmsButton variant="secondary" onClick={() => setStartDate(today)}>今天</PmsButton>
          <PmsButton variant="secondary" onClick={() => setStartDate(addDays(startDate, days))}>下一段</PmsButton>
          <input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} className={`${inputClass} w-auto`} />
          {[7, 14, 30].map(value => (
            <button
              key={value}
              onClick={() => setDays(value)}
              className={`rounded-xl px-3 py-2 text-sm font-semibold ${days === value ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
            >
              {value} 日
            </button>
          ))}
        </div>

        {calendar.isFetching ? <p className="mb-2 text-xs text-slate-400">正在更新日曆…</p> : null}
        <div className="overflow-auto rounded-2xl border border-slate-200">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 min-w-48 bg-white px-3 py-3 text-left font-semibold text-slate-700">房型</th>
                {dates.map(date => (
                  <th
                    key={date}
                    className={`sticky top-0 min-w-24 px-2 py-3 text-center font-medium ${
                      isWeekendNight(date) ? "bg-indigo-50 text-indigo-700" : "bg-slate-50 text-slate-600"
                    }`}
                  >
                    <div>{formatDateLabel(date)}</div>
                    <div className="text-xs">{weekdayLabel(date)}</div>
                    {date === today ? <div className="mt-1 inline-flex rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] text-white">今天</div> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rooms.map(room => {
                const cover = parseJsonList(room.images)[0];
                return (
                  <tr key={room.roomTypeId} className="border-t border-slate-200">
                    <td className="sticky left-0 z-10 bg-white px-3 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-10 w-12 overflow-hidden rounded-lg bg-slate-100">
                          {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : null}
                        </div>
                        <div>
                          <p className="font-semibold text-slate-900">{room.roomName}</p>
                          <p className="text-xs text-slate-500">平日 {money(room.weekdayPrice)} · 假日 {money(room.weekendPrice)}</p>
                        </div>
                      </div>
                    </td>
                    {dates.map(date => {
                      const cell = room.dates.find(item => item.date === date);
                      const remaining = cell?.remaining ?? room.defaultQuota;
                      const quota = cell?.maxSalesQuantity ?? room.defaultQuota;
                      const open = cell?.isAvailable ?? true;
                      const tone = cellTone(remaining, open);
                      const rate = effectiveNightlyRate(room, cell || {}, date);
                      const toneClass = {
                        open: "bg-emerald-50 text-emerald-800",
                        low: "bg-amber-50 text-amber-800",
                        full: "bg-rose-50 text-rose-700",
                        closed: "bg-rose-100 text-rose-800",
                      }[tone];
                      const label = !open ? "已關房" : remaining <= 0 ? "已滿" : `剩 ${remaining}/${quota}`;
                      return (
                        <td key={date} className="p-1">
                          <button
                            onClick={() => setSelected({ roomTypeId: room.roomTypeId, date })}
                            className={`w-full rounded-xl px-2 py-2 text-center ${toneClass}`}
                          >
                            <div className="text-xs font-semibold">{label}</div>
                            <div className="text-[11px]">{money(rate)}</div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </PmsCard>

      {selected && selectedRoom && selectedCell ? (
        <CellEditor
          roomTypeId={selected.roomTypeId}
          roomName={selectedRoom.roomName}
          date={selected.date}
          cell={selectedCell}
          weekdayPrice={selectedRoom.weekdayPrice}
          weekendPrice={selectedRoom.weekendPrice}
          onClose={() => setSelected(null)}
          onSaved={refresh}
        />
      ) : null}

      <BulkEditor
        open={bulkOpen}
        rooms={rooms.map(room => ({ id: room.roomTypeId, name: room.roomName }))}
        onClose={() => setBulkOpen(false)}
        onSaved={refresh}
      />
    </div>
  );
}

function CellEditor({
  roomTypeId,
  roomName,
  date,
  cell,
  weekdayPrice,
  weekendPrice,
  onClose,
  onSaved,
}: {
  roomTypeId: number;
  roomName: string;
  date: string;
  cell: {
    isAvailable: boolean;
    maxSalesQuantity: number;
    bookedQuantity: number;
    remaining: number;
    weekdayPrice: number | null;
    weekendPrice: number | null;
  };
  weekdayPrice: number;
  weekendPrice: number;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(cell.isAvailable);
  const [quota, setQuota] = useState(cell.maxSalesQuantity);
  const [price, setPrice] = useState(String(isWeekendNight(date) ? (cell.weekendPrice ?? weekendPrice) : (cell.weekdayPrice ?? weekdayPrice)));
  const batch = trpc.roomAvailability.batchUpdate.useMutation({
    onSuccess: async () => {
      toast.success("當日房態已更新");
      await onSaved();
      onClose();
    },
    onError: error => toast.error(error.message),
  });

  return (
    <Modal open title={`${roomName} · ${date}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">已訂 {cell.bookedQuantity} 間，剩餘 {cell.remaining} 間。</p>
        <Toggle checked={open} onChange={setOpen} label={open ? "開房" : "關房"} />
        <Field label="當日配額">
          <div className="flex items-center gap-2">
            <PmsButton variant="secondary" onClick={() => setQuota(Math.max(cell.bookedQuantity, quota - 1))}>−</PmsButton>
            <span className="w-10 text-center font-semibold">{quota}</span>
            <PmsButton variant="secondary" onClick={() => setQuota(Math.min(50, quota + 1))}>＋</PmsButton>
          </div>
        </Field>
        <Field label="當日房價">
          <input className={inputClass} value={price} onChange={event => setPrice(event.target.value)} />
        </Field>
        <PmsButton
          className="w-full"
          disabled={batch.isPending}
          onClick={() => {
            const nextPrice = Number(price);
            if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
              toast.error("請輸入有效當日房價");
              return;
            }
            batch.mutate({
              roomTypeIds: [roomTypeId],
              dates: [date],
              isAvailable: open,
              maxSalesQuantity: quota,
              ...(isWeekendNight(date) ? { weekendPrice: nextPrice } : { weekdayPrice: nextPrice }),
              reason: open ? "恢復開房" : "櫃檯關房",
            });
          }}
        >
          儲存當日設定
        </PmsButton>
      </div>
    </Modal>
  );
}

function BulkEditor({
  open,
  rooms,
  onClose,
  onSaved,
}: {
  open: boolean;
  rooms: Array<{ id: number; name: string }>;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const today = taipeiToday();
  const [roomIds, setRoomIds] = useState<number[]>([]);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [available, setAvailable] = useState(true);
  const [quota, setQuota] = useState("");
  const batch = trpc.roomAvailability.batchUpdate.useMutation({
    onSuccess: async () => {
      toast.success("批量設定已完成");
      await onSaved();
      onClose();
    },
    onError: error => toast.error(error.message),
  });

  const toggleRoom = (id: number) => {
    setRoomIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };
  const toggleDay = (day: number) => {
    setWeekdays(prev => (prev.includes(day) ? prev.filter(item => item !== day) : [...prev, day]));
  };

  return (
    <Modal open={open} title="批量設定房態" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">選擇房型</p>
          <div className="flex flex-wrap gap-2">
            {rooms.map(room => (
              <button
                key={room.id}
                onClick={() => toggleRoom(room.id)}
                className={`rounded-full px-3 py-1.5 text-sm ${roomIds.includes(room.id) ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                {room.name}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="開始日期">
            <input type="date" className={inputClass} value={start} onChange={event => setStart(event.target.value)} />
          </Field>
          <Field label="結束日期">
            <input type="date" className={inputClass} value={end} onChange={event => setEnd(event.target.value)} />
          </Field>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">星期篩選（未選則套用全部）</p>
          <div className="flex flex-wrap gap-2">
            {["週日", "週一", "週二", "週三", "週四", "週五", "週六"].map((label, index) => (
              <button
                key={label}
                onClick={() => toggleDay(index)}
                className={`rounded-full px-3 py-1.5 text-sm ${weekdays.includes(index) ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => setWeekdays([5, 6])}
              className="rounded-full bg-amber-50 px-3 py-1.5 text-sm text-amber-700"
            >
              僅週五週六
            </button>
          </div>
        </div>
        <Toggle checked={available} onChange={setAvailable} label={available ? "批量開房" : "批量關房"} />
        <Field label="每日配額（選填）">
          <input className={inputClass} value={quota} onChange={event => setQuota(event.target.value)} placeholder="例如 2" />
        </Field>
        <PmsButton
          className="w-full"
          disabled={batch.isPending || roomIds.length === 0}
          onClick={() => {
            const dates = datesInRange(start, end, weekdays);
            if (!dates.length) {
              toast.error("請選擇有效的日期區間");
              return;
            }
            batch.mutate({
              roomTypeIds: roomIds,
              dates,
              isAvailable: available,
              maxSalesQuantity: quota ? Number(quota) : undefined,
              reason: available ? "批量開房" : "批量關房",
            });
          }}
        >
          套用批量設定
        </PmsButton>
      </div>
    </Modal>
  );
}

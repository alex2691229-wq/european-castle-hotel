import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { uploadAdminImage } from "@/lib/admin-upload";
import { AMENITY_CHIPS, isTruthyFlag, money, parseJsonList } from "./lib";
import { Drawer, Field, PmsButton, PmsCard, Toggle, inputClass } from "./ui";

type RoomForm = {
  id?: number;
  name: string;
  description: string;
  capacity: string;
  price: string;
  weekendPrice: string;
  maxSalesQuantity: string;
  amenities: string[];
  images: string[];
  isActive: boolean;
  isAvailable: boolean;
};

const emptyForm = (): RoomForm => ({
  name: "",
  description: "",
  capacity: "2",
  price: "",
  weekendPrice: "",
  maxSalesQuantity: "2",
  amenities: [],
  images: [],
  isActive: true,
  isAvailable: true,
});

export default function RoomsModule() {
  const roomsQuery = trpc.roomTypes.listAdmin.useQuery();
  const utils = trpc.useUtils();
  const [showInactive, setShowInactive] = useState(false);
  const [form, setForm] = useState<RoomForm | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const update = trpc.roomTypes.update.useMutation({
    onSuccess: async () => {
      toast.success("房型已更新");
      await utils.roomTypes.listAdmin.invalidate();
      await utils.roomTypes.list.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const create = trpc.roomTypes.create.useMutation({
    onSuccess: async () => {
      toast.success("房型已新增");
      setForm(null);
      await utils.roomTypes.listAdmin.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const rooms = roomsQuery.data || [];
  const visible = rooms.filter(room => showInactive || isTruthyFlag(room.isActive));

  const openEdit = (room: (typeof rooms)[number]) => {
    setForm({
      id: room.id,
      name: room.name,
      description: room.description || "",
      capacity: String(room.capacity || 2),
      price: String(room.price || ""),
      weekendPrice: String(room.weekendPrice || room.price || ""),
      maxSalesQuantity: String(room.maxSalesQuantity || 2),
      amenities: parseJsonList(room.amenities),
      images: parseJsonList(room.images),
      isActive: isTruthyFlag(room.isActive),
      isAvailable: isTruthyFlag(room.isAvailable),
    });
  };

  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) {
      toast.error("請輸入房型名稱");
      return;
    }
    if (!form.description.trim()) {
      toast.error("請輸入房型說明");
      return;
    }
    if (!(Number(form.price) > 0)) {
      toast.error("請輸入有效平日價格");
      return;
    }
    const payload = {
      name: form.name,
      description: form.description,
      capacity: Number(form.capacity),
      price: Number(form.price),
      weekendPrice: Number(form.weekendPrice || form.price),
      maxSalesQuantity: Number(form.maxSalesQuantity),
      amenities: form.amenities,
      images: form.images,
      isActive: form.isActive,
      isAvailable: form.isAvailable,
    };
    if (form.id) {
      await update.mutateAsync({ id: form.id, ...payload });
      setForm(null);
    } else {
      await create.mutateAsync(payload);
    }
  };

  const onUpload = async (files: FileList | null) => {
    if (!files || !form) return;
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of Array.from(files)) {
        urls.push(await uploadAdminImage(file));
      }
      setForm({ ...form, images: [...form.images, ...urls] });
      toast.success("照片已上傳");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上傳失敗");
    } finally {
      setUploading(false);
    }
  };

  const preview = useMemo(() => form, [form]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">房型與相簿管理</h2>
          <p className="mt-1 text-sm text-slate-500">日常只顯示上架中的主力房型，舊房型可另外展開。</p>
        </div>
        <div className="flex items-center gap-3">
          <Toggle checked={showInactive} onChange={setShowInactive} label="顯示已下架房型" />
          <PmsButton onClick={() => setForm(emptyForm())}>新增房型</PmsButton>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(room => {
          const images = parseJsonList(room.images);
          return (
            <PmsCard key={room.id} className="overflow-hidden">
              <div className="h-40 bg-slate-100">
                {images[0] ? <img src={images[0]} alt={room.name} className="h-full w-full object-cover" /> : null}
              </div>
              <div className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{room.name}</h3>
                    <p className="text-sm text-slate-500">平日 {money(room.price)} · 假日 {money(room.weekendPrice || room.price)}</p>
                    <p className="text-sm text-slate-500">每日配額 {room.maxSalesQuantity} 間</p>
                  </div>
                  <Toggle
                    checked={isTruthyFlag(room.isAvailable) && isTruthyFlag(room.isActive)}
                    onChange={next => update.mutate({ id: room.id, isAvailable: next, isActive: next ? true : room.isActive })}
                  />
                </div>
                <PmsButton variant="secondary" className="w-full" onClick={() => openEdit(room)}>編輯房型</PmsButton>
              </div>
            </PmsCard>
          );
        })}
      </div>

      <Drawer open={Boolean(form)} title={form?.id ? "編輯房型" : "新增房型"} onClose={() => setForm(null)}>
        {form ? (
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-900">相簿</p>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={event => onUpload(event.target.files)} />
              <PmsButton variant="secondary" disabled={uploading} onClick={() => fileRef.current?.click()}>
                {uploading ? "上傳中…" : "上傳照片"}
              </PmsButton>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {form.images.map((url, index) => (
                  <div key={`${url}-${index}`} className="overflow-hidden rounded-xl border border-slate-200">
                    <img src={url} alt="" className="h-24 w-full object-cover" />
                    <div className="flex flex-wrap gap-1 p-2">
                      <button className="text-xs font-medium text-indigo-600" onClick={() => setForm({ ...form, images: [url, ...form.images.filter((_, i) => i !== index)] })}>設為封面</button>
                      <button className="text-xs text-slate-500" disabled={index === 0} onClick={() => {
                        const next = [...form.images];
                        [next[index - 1], next[index]] = [next[index], next[index - 1]];
                        setForm({ ...form, images: next });
                      }}>上移</button>
                      <button className="text-xs text-slate-500" disabled={index === form.images.length - 1} onClick={() => {
                        const next = [...form.images];
                        [next[index + 1], next[index]] = [next[index], next[index + 1]];
                        setForm({ ...form, images: next });
                      }}>下移</button>
                      <button className="text-xs text-rose-600" onClick={() => setForm({ ...form, images: form.images.filter((_, i) => i !== index) })}>刪除</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-900">基本資訊</p>
              <Field label="房型名稱"><input className={inputClass} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></Field>
              <Field label="說明"><textarea className={`${inputClass} min-h-24`} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></Field>
              <Field label="可住人數"><input className={inputClass} value={form.capacity} onChange={event => setForm({ ...form, capacity: event.target.value })} /></Field>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-900">定價與配額</p>
              <Field label="平日價"><input className={inputClass} value={form.price} onChange={event => setForm({ ...form, price: event.target.value })} /></Field>
              <Field label="假日價"><input className={inputClass} value={form.weekendPrice} onChange={event => setForm({ ...form, weekendPrice: event.target.value })} /></Field>
              <Field label="每日最大配額"><input className={inputClass} value={form.maxSalesQuantity} onChange={event => setForm({ ...form, maxSalesQuantity: event.target.value })} /></Field>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-900">設施標籤</p>
              <div className="flex flex-wrap gap-2">
                {AMENITY_CHIPS.map(chip => {
                  const active = form.amenities.includes(chip);
                  return (
                    <button
                      key={chip}
                      onClick={() => setForm({
                        ...form,
                        amenities: active ? form.amenities.filter(item => item !== chip) : [...form.amenities, chip],
                      })}
                      className={`rounded-full px-3 py-1 text-sm ${active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
              <input
                className={`${inputClass} mt-2`}
                placeholder="輸入自訂設施後按 Enter"
                onKeyDown={event => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    const value = event.currentTarget.value.trim();
                    if (value && !form.amenities.includes(value)) {
                      setForm({ ...form, amenities: [...form.amenities, value] });
                    }
                    event.currentTarget.value = "";
                  }
                }}
              />
            </div>

            <Toggle checked={form.isActive && form.isAvailable} onChange={next => setForm({ ...form, isActive: next, isAvailable: next })} label="上架並開放線上訂房" />

            {preview ? (
              <div className="rounded-2xl border border-slate-200 p-3">
                <p className="mb-2 text-xs font-semibold text-slate-500">官網卡片預覽</p>
                <div className="overflow-hidden rounded-xl bg-slate-50">
                  {preview.images[0] ? <img src={preview.images[0]} alt="" className="h-28 w-full object-cover" /> : <div className="h-28 bg-slate-100" />}
                  <div className="p-3">
                    <p className="font-semibold text-slate-900">{preview.name || "未命名房型"}</p>
                    <p className="text-sm text-slate-500">平日 {money(preview.price)} 起</p>
                  </div>
                </div>
              </div>
            ) : null}

            <PmsButton className="w-full" disabled={update.isPending || create.isPending} onClick={save}>儲存房型</PmsButton>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}

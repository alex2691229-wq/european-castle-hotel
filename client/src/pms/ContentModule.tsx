import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { uploadAdminImage } from "@/lib/admin-upload";
import { isLegacyPlaceholderUrl, isTruthyFlag, parseJsonList } from "./lib";
import { Drawer, Field, Modal, PmsButton, PmsCard, Toggle, inputClass } from "./ui";

type NewsForm = {
  id?: number;
  title: string;
  content: string;
  type: "announcement" | "promotion" | "event";
  image: string;
  isPublished: boolean;
};

const emptyNews = (): NewsForm => ({
  title: "",
  content: "",
  type: "announcement",
  image: "",
  isPublished: true,
});

export default function ContentModule() {
  const homeQuery = trpc.homeConfig.get.useQuery();
  const newsQuery = trpc.news.listAdmin.useQuery();
  const utils = trpc.useUtils();
  const [heroTitle, setHeroTitle] = useState("歐堡商務汽車旅館");
  const [heroSubtitle, setHeroSubtitle] = useState("台南新營・私人車庫／露天停車・線上即時訂房");
  const [lineOfficialUrl, setLineOfficialUrl] = useState("https://lin.ee/70Cez8f");
  const [heroImage, setHeroImage] = useState("");
  const [savingHome, setSavingHome] = useState(false);
  const [newsForm, setNewsForm] = useState<NewsForm | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const heroInput = useRef<HTMLInputElement>(null);
  const newsInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!homeQuery.data) return;
    const images = parseJsonList(homeQuery.data.carouselImages);
    setHeroImage(images[0] || "");
    setHeroTitle(homeQuery.data.heroTitle || "歐堡商務汽車旅館");
    setHeroSubtitle(homeQuery.data.heroSubtitle || "台南新營・私人車庫／露天停車・線上即時訂房");
    setLineOfficialUrl(homeQuery.data.lineOfficialUrl || "https://lin.ee/70Cez8f");
  }, [homeQuery.data]);

  const updateHome = trpc.homeConfig.update.useMutation({
    onSuccess: async () => {
      toast.success("首頁主視覺已儲存");
      await utils.homeConfig.get.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const createNews = trpc.news.create.useMutation({
    onSuccess: async () => {
      toast.success("消息已新增");
      setNewsForm(null);
      await Promise.all([utils.news.listAdmin.invalidate(), utils.news.list.invalidate()]);
    },
    onError: error => toast.error(error.message),
  });
  const updateNews = trpc.news.update.useMutation({
    onSuccess: async () => {
      toast.success("消息已更新");
      setNewsForm(null);
      await Promise.all([utils.news.listAdmin.invalidate(), utils.news.list.invalidate()]);
    },
    onError: error => toast.error(error.message),
  });
  const deleteNews = trpc.news.delete.useMutation({
    onSuccess: async () => {
      toast.success("消息已刪除");
      setDeleteId(null);
      await Promise.all([utils.news.listAdmin.invalidate(), utils.news.list.invalidate()]);
    },
    onError: error => toast.error(error.message),
  });

  const saveHome = async () => {
    setSavingHome(true);
    try {
      const existing = parseJsonList(homeQuery.data?.carouselImages);
      const carousel = heroImage ? [heroImage, ...existing.filter(url => url !== heroImage)] : existing;
      await updateHome.mutateAsync({
        carouselImages: JSON.stringify(carousel),
        heroTitle,
        heroSubtitle,
        lineOfficialUrl,
      });
    } finally {
      setSavingHome(false);
    }
  };

  const uploadHero = async (file?: File) => {
    if (!file) return;
    try {
      const url = await uploadAdminImage(file);
      setHeroImage(url);
      toast.success("主視覺已上傳，請記得儲存");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上傳失敗");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900">官網內容管理</h2>
        <p className="mt-1 text-sm text-slate-500">更新首頁主視覺與最新消息，儲存後官網會立即套用。</p>
      </div>

      <PmsCard className="overflow-hidden">
        <div className="grid gap-0 lg:grid-cols-2">
          <div className="relative min-h-56 bg-slate-100">
            {heroImage && !isLegacyPlaceholderUrl(heroImage) ? (
              <img src={heroImage} alt="首頁主視覺預覽" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full min-h-56 items-center justify-center px-6 text-center text-sm text-slate-500">
                {heroImage && isLegacyPlaceholderUrl(heroImage)
                  ? "目前仍是舊的預留圖片，請上傳正式主視覺後儲存。"
                  : "尚未設定主視覺，官網會使用預設外觀照片。"}
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/70 to-transparent p-4 text-white">
              <p className="text-lg font-semibold">{heroTitle}</p>
              <p className="text-sm text-white/80">{heroSubtitle}</p>
            </div>
          </div>
          <div className="space-y-3 p-5">
            <h3 className="text-lg font-semibold text-slate-900">首頁主視覺</h3>
            <input ref={heroInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event => uploadHero(event.target.files?.[0])} />
            <PmsButton variant="secondary" onClick={() => heroInput.current?.click()}>上傳／更換主視覺</PmsButton>
            <Field label="主標題"><input className={inputClass} value={heroTitle} onChange={event => setHeroTitle(event.target.value)} /></Field>
            <Field label="副標題"><input className={inputClass} value={heroSubtitle} onChange={event => setHeroSubtitle(event.target.value)} /></Field>
            <Field label="官方 LINE 連結"><input className={inputClass} value={lineOfficialUrl} onChange={event => setLineOfficialUrl(event.target.value)} /></Field>
            <PmsButton disabled={savingHome} onClick={saveHome}>儲存首頁設定</PmsButton>
          </div>
        </div>
      </PmsCard>

      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-slate-900">最新消息</h3>
        <PmsButton onClick={() => setNewsForm(emptyNews())}>新增消息</PmsButton>
      </div>

      <div className="space-y-3">
        {(newsQuery.data || []).map(item => (
          <PmsCard key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold text-slate-900">{item.title}</p>
              <p className="text-sm text-slate-500">{isTruthyFlag(item.isPublished) ? "已發布" : "草稿"}</p>
            </div>
            <div className="flex gap-2">
              <PmsButton
                variant="secondary"
                onClick={() => updateNews.mutate({
                  id: item.id,
                  title: item.title,
                  content: item.content,
                  type: item.type,
                  image: item.coverImage || undefined,
                  isPublished: !isTruthyFlag(item.isPublished),
                })}
              >
                {isTruthyFlag(item.isPublished) ? "改為草稿" : "發布"}
              </PmsButton>
              <PmsButton
                variant="secondary"
                onClick={() => setNewsForm({
                  id: item.id,
                  title: item.title,
                  content: item.content,
                  type: (item.type as NewsForm["type"]) || "announcement",
                  image: item.coverImage || "",
                  isPublished: isTruthyFlag(item.isPublished),
                })}
              >
                編輯
              </PmsButton>
              <PmsButton variant="danger" onClick={() => setDeleteId(item.id)}>刪除</PmsButton>
            </div>
          </PmsCard>
        ))}
      </div>

      <Drawer open={Boolean(newsForm)} title={newsForm?.id ? "編輯消息" : "新增消息"} onClose={() => setNewsForm(null)}>
        {newsForm ? (
          <div className="space-y-3">
            <Field label="標題"><input className={inputClass} value={newsForm.title} onChange={event => setNewsForm({ ...newsForm, title: event.target.value })} /></Field>
            <Field label="內容"><textarea className={`${inputClass} min-h-40`} value={newsForm.content} onChange={event => setNewsForm({ ...newsForm, content: event.target.value })} /></Field>
            <Field label="類型">
              <select className={inputClass} value={newsForm.type} onChange={event => setNewsForm({ ...newsForm, type: event.target.value as NewsForm["type"] })}>
                <option value="announcement">最新消息</option>
                <option value="promotion">優惠活動</option>
                <option value="event">活動公告</option>
              </select>
            </Field>
            <input ref={newsInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async event => {
              const file = event.target.files?.[0];
              if (!file) return;
              try {
                const url = await uploadAdminImage(file);
                setNewsForm({ ...newsForm, image: url });
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "上傳失敗");
              }
            }} />
            <PmsButton variant="secondary" onClick={() => newsInput.current?.click()}>上傳封面</PmsButton>
            {newsForm.image ? <img src={newsForm.image} alt="" className="h-32 w-full rounded-xl object-cover" /> : null}
            <Toggle checked={newsForm.isPublished} onChange={next => setNewsForm({ ...newsForm, isPublished: next })} label={newsForm.isPublished ? "發布" : "草稿"} />
            <PmsButton
              className="w-full"
              onClick={() => {
                if (!newsForm.title.trim() || !newsForm.content.trim()) {
                  toast.error("請輸入消息標題與內容");
                  return;
                }
                const payload = {
                  title: newsForm.title,
                  content: newsForm.content,
                  type: newsForm.type,
                  image: newsForm.image || undefined,
                  isPublished: newsForm.isPublished,
                };
                if (newsForm.id) updateNews.mutate({ id: newsForm.id, ...payload });
                else createNews.mutate(payload);
              }}
            >
              儲存消息
            </PmsButton>
          </div>
        ) : null}
      </Drawer>

      <Modal open={deleteId !== null} title="刪除消息" onClose={() => setDeleteId(null)}>
        <p className="text-sm text-slate-600">刪除後官網將不再顯示這則消息，確定要刪除嗎？</p>
        <div className="mt-4 flex justify-end gap-2">
          <PmsButton variant="secondary" onClick={() => setDeleteId(null)}>取消</PmsButton>
          <PmsButton variant="danger" onClick={() => deleteId && deleteNews.mutate({ id: deleteId })}>確認刪除</PmsButton>
        </div>
      </Modal>
    </div>
  );
}

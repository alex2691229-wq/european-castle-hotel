// @ts-nocheck
import React from 'react';
// @ts-nocheck
import { Card, CardContent } from "@/components/ui/card";
// DEPLOY_SYNC_ID: Production-v2.1
import { trpc } from "@/lib/trpc";
import { Sparkles, Bed, Car, Wifi, Coffee, Shield } from "lucide-react";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { TrackingModal } from "@/components/TrackingModal";
import { HOTEL_LINE_ID, HOTEL_LINE_URL, HOTEL_PHONE } from "@/lib/hotel-contact";

const DEFAULT_HERO_IMAGES = [
  "/hotel_exterior_night.webp",
  "/hotel_exterior_day.webp",
];

function normalizeHeroImageUrl(url: string): string {
  return url
    .replace("/api/hotel_exterior_night.webp", "/hotel_exterior_night.webp")
    .replace("/api/hotel_exterior_day.webp", "/hotel_exterior_day.webp");
}

export default function Home() {
  const { data: roomTypes, isLoading: roomsLoading } = trpc.roomTypes.list.useQuery();
  const { data: newsItems } = trpc.news.list.useQuery();
  const { data: homeConfig } = trpc.homeConfig.get.useQuery();
  const { data: featuredServices } = trpc.featuredServices.list.useQuery();
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);
  const [heroImages, setHeroImages] = useState<string[]>(DEFAULT_HERO_IMAGES);

  // 從資料庫更新輪播圖片
  useEffect(() => {
    if (homeConfig?.carouselImages) {
      try {
        const parsed = JSON.parse(homeConfig.carouselImages);
        const images = Array.isArray(parsed)
          ? parsed
              .filter((url) => typeof url === "string" && url.trim().length > 0)
              .map((url) => normalizeHeroImageUrl(url))
              .filter((url) => {
                try {
                  const host = new URL(url, window.location.origin).hostname.toLowerCase();
                  return host !== "placehold.co" && !host.endsWith(".placehold.co") && host !== "via.placeholder.com";
                } catch {
                  return url.startsWith("/");
                }
              })
          : [];
        if (images.length > 0) {
          setHeroImages(images);
        } else {
          setHeroImages(DEFAULT_HERO_IMAGES);
        }
      } catch (error) {
        console.error("Failed to parse carousel images:", error);
        setHeroImages(DEFAULT_HERO_IMAGES);
      }
    } else {
      setHeroImages(DEFAULT_HERO_IMAGES);
    }
  }, [homeConfig]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroImages.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [heroImages.length]);

  const features = [
    { 
      icon: Bed, 
      title: "精緻客房", 
      description: "舒適優雅的住宿空間", 
      image: homeConfig?.deluxeRoomImage || "/AbVYUA17Rufq.jpg" 
    },
    { 
      icon: Car, 
      title: "VIP車庫", 
      description: "獨立私密停車空間", 
      image: homeConfig?.vipGarageImage || "/OfTqVUKmzbwK.jpg" 
    },
    { icon: Wifi, title: "高速網路", description: "全館免費WiFi" },
    { icon: Coffee, title: "貼心服務", description: "24小時專業服務" },
    { icon: Shield, title: "安全隱私", description: "完善的安全設施" },
    { 
      icon: Sparkles, 
      title: "豪華設備", 
      description: "頂級衛浴與設施", 
      image: homeConfig?.facilitiesImage || "/bHcq5GRVaZdM.jpg" 
    },
  ];

  // 安全解析 JSON 的輔助函數
  const safeJsonParse = (jsonString: string | null | undefined, defaultValue: any[] = []) => {
    if (!jsonString || jsonString.trim() === '') return defaultValue;
    
    // 如果已經是陣列，直接返回
    if (Array.isArray(jsonString)) return jsonString;
    
    // 如果不是 JSON 格式（不以 [ 或 { 開頭），返回預設值
    const trimmed = jsonString.trim();
    if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) {
      return defaultValue;
    }
    
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : defaultValue;
    } catch (error) {
      console.warn('JSON parse error, using default value:', error);
      return defaultValue;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {homeConfig?.announcementBar ? (
        <div className="bg-[#C8A464] text-black text-center text-sm font-semibold px-4 py-2">
          {homeConfig.announcementBar}
        </div>
      ) : null}
      {/* Hero Section with Carousel */}
      <section className="relative h-screen">
        {/* Carousel Images */}
        <div className="absolute inset-0">
          {heroImages.map((image, index) => (
            <div
              key={index}
              className={`absolute inset-0 transition-opacity duration-1000 ${
                index === currentSlide ? "opacity-100" : "opacity-0"
              }`}
            >
              <img
                src={image}
                alt={`Slide ${index + 1}`}
                className="absolute inset-0 h-full w-full object-cover"
                onError={(e) => {
                  const fallback = DEFAULT_HERO_IMAGES[index % DEFAULT_HERO_IMAGES.length];
                  if (e.currentTarget.src.endsWith(fallback)) return;
                  e.currentTarget.src = fallback;
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-black/80" />
            </div>
          ))}
        </div>

       {/* Hero Content */}
        <div className="relative z-10 container mx-auto h-full flex flex-col justify-center items-center text-center">
          <div className="corner-frame max-w-4xl">
            <div className="space-y-6">
              <div className="inline-block">
                <div className="h-px w-20 bg-primary mx-auto mb-6" />
                <h1 className="text-5xl md:text-7xl font-bold text-foreground mb-4 text-gold-gradient">
                  {homeConfig?.heroTitle || "歐堡商務汽車旅館"}
                </h1>
                <p className="text-xl md:text-2xl text-muted-foreground tracking-widest">
                  EUROPEAN CASTLE HOTEL
                </p>
                <div className="h-px w-20 bg-primary mx-auto mt-6" />
              </div>
              
              <p className="text-lg md:text-xl text-foreground/90 max-w-2xl mx-auto leading-relaxed">
                {homeConfig?.heroSubtitle || "台南新營・私人車庫／露天停車・線上即時訂房"}
              </p>

              <div className="flex flex-col sm:flex-row gap-4 justify-center pt-6 px-4 sm:px-0">
                <Link 
                  href="/book" 
                  className="px-8 py-3 border-2 border-white text-white font-bold hover:bg-white/10 transition-all rounded shadow-gold hover:shadow-gold"
                >
                  線上即時訂房
                </Link>
                
                <a
                  href={homeConfig?.lineOfficialUrl || HOTEL_LINE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-8 py-3 bg-[#00C300] text-white font-bold hover:bg-[#00b300] transition-all rounded"
                >
                  LINE {HOTEL_LINE_ID} 專人訂房／詢問
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Carousel Controls */}
        <div className="absolute bottom-8 left-1/2 transform -translate-x-1/2 z-20 flex gap-2">
          {heroImages.map((_, index) => (
            <button
              key={index}
              onClick={() => setCurrentSlide(index)}
              className={`w-3 h-3 rounded-full transition-all ${
                index === currentSlide ? "bg-gold w-8" : "bg-gold/50 hover:bg-gold/75"
              }`}
            />
          ))}
        </div>
      </section>

      {/* Features Section - REMOVED */}
      <section className="hidden">
        <div className="container mx-auto px-4">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-bold text-gold mb-4">
              尊享服務
            </h2>
            <p className="text-gray-400 text-lg max-w-2xl mx-auto">
              我們為您精心準備每一項服務，確保您的住宿體驗無與倫比
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {/* Display featured services from database */}
            {featuredServices && featuredServices.length > 0 ? (
              featuredServices.map((service) => (
                <Card key={service.id} className="bg-black/60 border-gold/20 hover:border-gold/50 transition-all overflow-hidden group">
                  {service.image && (
                    <div className="h-40 overflow-hidden">
                      <img
                        src={service.image}
                        alt={service.title}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                      />
                    </div>
                  )}
                  <CardContent className="p-6">
                    <h3 className="text-xl font-bold text-gold mb-2">{service.title}</h3>
                    <p className="text-sm text-gold/70 mb-3">{service.titleEn}</p>
                    <p className="text-gray-400">{service.description}</p>
                  </CardContent>
                </Card>
              ))
            ) : (
              /* Fallback to default features if no featured services */
              features.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <Card key={index} className="bg-black/60 border-gold/20 hover:border-gold/50 transition-all overflow-hidden group">
                    {feature.image && (
                      <div className="h-40 overflow-hidden">
                        <img
                          src={feature.image}
                          alt={feature.title}
                          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                        />
                      </div>
                    )}
                    <CardContent className="p-6">
                      <Icon className="w-12 h-12 text-gold mb-4" />
                      <h3 className="text-xl font-bold text-gold mb-2">{feature.title}</h3>
                      <p className="text-gray-400">{feature.description}</p>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Featured Rooms Section */}
      <section className="py-20">
        <div className="container mx-auto px-4">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-bold text-gold mb-4">
              精選客房
            </h2>
            <p className="text-gray-400 text-lg max-w-2xl mx-auto">
              每間客房都經過精心設計，融合現代舒適與古典優雅
            </p>
          </div>

          {roomsLoading ? (
            <div className="text-center py-12">
              <p className="text-gray-400">載入中...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {roomTypes?.filter((room) => room.isActive !== false && room.isAvailable !== false).map((room) => {
                const images = safeJsonParse(room.images);
                const amenities = safeJsonParse(room.amenities);

                return (
                  <div
                    key={room.id}
                    onClick={() => window.location.href = `/rooms/${room.id}`}
                    className="cursor-pointer"
                  >
                    <Card className="bg-black/60 border-gold/20 hover:border-gold/50 transition-all overflow-hidden group">
                      {images.length > 0 && (
                        <div className="h-48 overflow-hidden">
                          <img
                            src={images[0]}
                            alt={room.name}
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                          />
                        </div>
                      )}
                      <CardContent className="p-6">
                        <h3 className="text-xl font-bold text-gold mb-2">{room.name}</h3>
                        <p className="text-gray-400 text-sm mb-4 line-clamp-2">{room.description}</p>
                        
                        <div className="flex justify-between items-center mb-4">
                          <div>
                            <p className="text-sm text-gray-500">平日價格</p>
                            <p className="text-xl font-bold text-gold">NT${Math.floor(Number(room.price)).toLocaleString()}</p>
                          </div>
                          {room.weekendPrice && (
                            <div>
                              <p className="text-sm text-gray-500">假日價格</p>
                              <p className="text-xl font-bold text-gold">NT${Math.floor(Number(room.weekendPrice)).toLocaleString()}</p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between">
                          <span className="text-sm text-gray-400">
                            {room.capacity} 人 • {room.size || "標準"}
                          </span>
                          <span className="text-gold text-sm font-semibold">查看詳情 →</span>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                );
              })}
            </div>
          )}

          <div className="text-center mt-12">
            <button
              onClick={() => window.location.href = '/rooms'}
              className="px-8 py-3 border-2 border-gold text-gold hover:bg-gold/10 transition-colors rounded font-semibold"
            >
              查看全部客房
            </button>
          </div>
        </div>
      </section>

      {/* Latest News Section */}
      {newsItems && newsItems.length > 0 && (
        <section className="py-20 bg-black/40 border-y border-gold/20">
          <div className="container mx-auto px-4">
            <div className="text-center mb-16">
              <h2 className="text-4xl md:text-5xl font-bold text-gold mb-4">
                最新消息
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {newsItems.slice(0, 2).map((news) => (
                <div
                  key={news.id}
                  onClick={() => window.location.href = '/news'}
                  className="cursor-pointer"
                >
                  <Card className="bg-black/60 border-gold/20 hover:border-gold/50 transition-all overflow-hidden group">
                    {news.coverImage && (
                      <div className="h-48 overflow-hidden">
                        <img
                          src={news.coverImage}
                          alt={news.title}
                          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                        />
                      </div>
                    )}
                    <CardContent className="p-6">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-xs bg-gold/20 text-gold px-3 py-1 rounded">
                          {news.type}
                        </span>
                        <span className="text-xs text-gray-500">
                          {new Date(news.publishDate).toLocaleDateString('zh-TW')}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-gold mb-2 line-clamp-2">
                        {news.title}
                      </h3>
                      <p className="text-gray-400 text-sm line-clamp-3">{news.content}</p>
                    </CardContent>
                  </Card>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* LINE Customer Service Section */}
      <section className="py-20 bg-gradient-to-r from-green-900/20 to-green-800/20 border-y border-green-500/20">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-4xl md:text-5xl font-bold text-foreground mb-4">
              💬 LINE 客服
            </h2>
            <p className="text-muted-foreground text-lg">
              有任何問題？立即透過 LINE 與我們聯繫
            </p>
          </div>

          <div className="flex flex-col items-center justify-center">
            {/* QR Code - Center */}
            <div className="flex flex-col items-center justify-center p-6 bg-white rounded-lg mb-8">
              <p className="text-sm text-gray-600 mb-4 font-medium">掃描 QR Code 添加好友</p>
              <img 
                src="/line-qrcode.jpg" 
                alt="LINE QR Code" 
                className="w-56 h-56 object-contain"
              />
              <p className="text-xs text-gray-500 mt-4">或搜尋帳號：@526vqbky</p>
            </div>

            {/* Info and Button */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-2xl w-full">
              <div className="bg-black/30 p-6 rounded-lg border border-green-500/30">
                <h3 className="text-lg font-bold text-green-400 mb-4">
                  ✓ 快速回應
                </h3>
                <p className="text-gray-300 text-sm">
                  我們的客服團隊會在 1 小時內回覆您的訊息
                </p>
              </div>

              <div className="bg-black/30 p-6 rounded-lg border border-green-500/30">
                <h3 className="text-lg font-bold text-green-400 mb-4">
                  ⏰ 全年無休
                </h3>
                <p className="text-gray-300 text-sm">
                  我們全年無休為您服務
                </p>
              </div>
            </div>

            <a
              href="https://lin.ee/70Cez8f"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-8 px-8 py-3 bg-green-600 text-white font-bold rounded hover:bg-green-700 transition-colors inline-block"
            >
              加入 LINE 好友
            </a>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-4xl md:text-5xl font-bold text-gold mb-6">
            準備好享受奢華住宿嗎？
          </h2>
          <p className="text-gray-400 text-lg mb-8 max-w-2xl mx-auto">
            立即預訂您的房間，體驗歐堡商務汽車旅館的獨特魅力。電話 {HOTEL_PHONE}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <button
              onClick={() => window.location.href = '/book'}
              className="px-12 py-4 bg-gold text-white font-bold text-lg hover:bg-gold/90 transition-colors rounded"
            >
              線上即時訂房
            </button>
            <a
              href={homeConfig?.lineOfficialUrl || HOTEL_LINE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-12 py-4 bg-[#00C300] text-white font-bold text-lg rounded"
            >
              LINE {HOTEL_LINE_ID} 專人訂房
            </a>
          </div>
        </div>
      </section>

      {/* Tracking Modal */}
      <TrackingModal 
        isOpen={isTrackingOpen} 
        onClose={() => setIsTrackingOpen(false)} 
      />
    </div>
  );
}

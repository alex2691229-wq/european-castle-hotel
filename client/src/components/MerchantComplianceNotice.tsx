import React from "react";
import { Link } from "wouter";
import {
  HOTEL_CHECK_IN,
  HOTEL_CHECK_OUT,
  HOTEL_FULL_ADDRESS,
  HOTEL_LINE_ID,
  HOTEL_LINE_URL,
  HOTEL_NAME,
  HOTEL_PHONE,
  HOTEL_PHONE_TEL,
  HOTEL_TAX_ID,
} from "@/lib/hotel-contact";

export default function MerchantComplianceNotice() {
  return (
    <section className="mt-10 rounded-xl border border-[#C8A464]/40 bg-[#0B162C] p-5 text-sm text-slate-200">
      <h2 className="text-lg font-bold text-[#D4AF37] mb-3">商家資訊與訂房須知</h2>
      <div className="grid gap-2 md:grid-cols-2">
        <p>商家名稱：{HOTEL_NAME}</p>
        <p>統一編號：{HOTEL_TAX_ID}</p>
        <p>地址：{HOTEL_FULL_ADDRESS}</p>
        <p>
          24 小時電話：
          <a className="text-[#D4AF37] underline ml-1" href={`tel:${HOTEL_PHONE_TEL}`}>
            {HOTEL_PHONE}
          </a>
        </p>
        <p>
          官方 LINE：
          <a className="text-[#D4AF37] underline ml-1" href={HOTEL_LINE_URL} target="_blank" rel="noreferrer">
            {HOTEL_LINE_ID}
          </a>
        </p>
        <p>入住／退房：{HOTEL_CHECK_IN} ／ {HOTEL_CHECK_OUT}</p>
      </div>

      <div className="mt-4 space-y-2 text-slate-300 leading-relaxed">
        <p className="font-semibold text-white">交通部觀光署個別旅客訂房取消／退款參考標準</p>
        <p>入住日 14 日前取消：退還已付金額 100%；10–13 日前：70%；7–9 日前：50%；4–6 日前：40%；2–3 日前：30%；1 日前：20%；當日取消或未入住：得不退費。實際退款由櫃檯依訂單與現場狀況辦理，亦可來電 {HOTEL_PHONE} 或 LINE {HOTEL_LINE_ID}。</p>
        <p>
          個人資料僅用於訂房、付款與住宿服務，詳見
          <Link href="/privacy" className="text-[#D4AF37] underline mx-1">隱私權政策</Link>
          與
          <Link href="/terms" className="text-[#D4AF37] underline mx-1">服務條款</Link>。
        </p>
      </div>
    </section>
  );
}

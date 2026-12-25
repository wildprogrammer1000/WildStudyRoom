export type Notice = { id: number; title: string; body: string; published: number; updatedAt: number };
export type Inquiry = {
  id: number;
  title: string;
  body: string;
  answer: string;
  createdAt: number;
  answeredAt: number | null;
};
export type AdminInquiry = Inquiry & { userId: number; name: string };
export type Member = {
  id: number;
  number: string;
  nickname: string | null;
  createdAt: number;
  visits: number;
  seat: number | null;
};
export type Overview = {
  users: number;
  today: number;
  seats: number[];
  week: { date: number; users: number }[];
  pending: number;
  inquiries: AdminInquiry[];
  notices: Notice[];
};
export type AdminSession = { loggedIn: boolean; mustChange: boolean; needsCode: boolean };
export type Page<T> = { items: T[]; count: number };
export const ADMIN_PASSWORD_MIN = 8;
export const PAGE_SIZE = 12;
export const TITLE_LIMIT = 60;
export const BODY_LIMIT = 1000;

/** Rollar va huquqlar. Server ham, mijozlar ham shu yagona jadvaldan foydalanadi. */

export const ROLES = ['owner', 'manager', 'pharmacist', 'storekeeper', 'accountant', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS_UZ: Record<Role, string> = {
  owner: 'Egasi',
  manager: 'Mudir',
  pharmacist: 'Provizor-kassir',
  storekeeper: 'Omborchi',
  accountant: 'Buxgalter',
  viewer: "Faqat ko'ruvchi",
};

export const PERMISSIONS = [
  'org.manage', // tashkilot, filial, kassa, foydalanuvchilar
  'catalog.read',
  'catalog.write',
  'stock.read',
  'stock.receive', // kirim hujjatlari
  'stock.move', // ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish
  'stock.inventory',
  'price.write',
  'price.override', // tannarxdan past narx kabi istisnolar
  'sales.read',
  'pos.sell',
  'pos.refund',
  'pos.discount',
  'pos.void',
  'reports.read',
  'edo.use',
  'edo.sign', // kiruvchi EHF ni Didox'da qabul qilish yoki rad etish (E-IMZO imzosi bilan)
  'orders.use', // distribyutor narxlarini ko'rish, buyurtma tuzish va yuborish
  'audit.read',
  'recall.manage', // seriyani bloklash
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = PERMISSIONS as readonly Permission[];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== 'org.manage'),
  pharmacist: ['catalog.read', 'stock.read', 'sales.read', 'pos.sell', 'pos.refund', 'pos.discount'],
  storekeeper: [
    'catalog.read',
    'catalog.write',
    'stock.read',
    'stock.receive',
    'stock.move',
    'stock.inventory',
    'edo.use',
    'orders.use',
  ],
  accountant: ['catalog.read', 'stock.read', 'sales.read', 'reports.read', 'edo.use', 'edo.sign', 'audit.read'],
  viewer: ['catalog.read', 'stock.read', 'sales.read', 'reports.read'],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Operator talabi: parol kamida 6 belgi. Boshqaruv rollari uchun qattiqroq talab. */
export function validatePassword(password: string, role: Role): string | null {
  const min = role === 'owner' || role === 'manager' ? 8 : 6;
  if (password.length < min) return `Parol kamida ${min} belgidan iborat bo'lishi kerak`;
  if (/^(.)\1+$/.test(password)) return "Parol bir xil belgilardan iborat bo'lmasligi kerak";
  return null;
}

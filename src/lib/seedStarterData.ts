import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { ProductCategory, ProductImageKey, StoreCategory, StoreImageKey } from '../types';

interface StarterStoreSeed {
  id: string;
  name: string;
  category: StoreCategory;
  neighborhood: string;
  description: string;
  imageKey: StoreImageKey;
  deliveryFee: number;
  etaMinutes: number;
  merchantName: string;
  merchantPhone: string;
  merchantEmail: string;
  products: {
    id: string;
    name: string;
    category: ProductCategory;
    unit: string;
    price: number;
    imageKey: ProductImageKey;
  }[];
}

const STARTER_STORES: StarterStoreSeed[] = [
  {
    id: 'store_verduleria_el_mercadito',
    name: 'Verdulería El Mercadito',
    category: 'verduleria',
    neighborhood: 'Av. San Martín 420 · Centro',
    description: 'Frutas y verduras frescas seleccionadas cada mañana directo del mercado central.',
    imageKey: 'store_verduleria',
    deliveryFee: 1.5,
    etaMinutes: 20,
    merchantName: 'Mateo Morales',
    merchantPhone: '+5491145001122',
    merchantEmail: 'elmercadito.barrio@gmail.com',
    products: [
      {
        id: 'prod_merc_tomate',
        name: 'Tomate Redondo Fresco',
        category: 'frutas_verduras',
        unit: '1 kg',
        price: 2.4,
        imageKey: 'cat_frutas_verduras',
      },
      {
        id: 'prod_merc_palta',
        name: 'Palta Hass Madura',
        category: 'frutas_verduras',
        unit: '2 unidades',
        price: 3.2,
        imageKey: 'cat_frutas_verduras',
      },
      {
        id: 'prod_merc_papa',
        name: 'Papa Blanca Cepillada',
        category: 'frutas_verduras',
        unit: '2 kg',
        price: 2.8,
        imageKey: 'none',
      },
      {
        id: 'prod_merc_lechuga',
        name: 'Lechuga Mantecosa Orgánica',
        category: 'frutas_verduras',
        unit: '1 planta',
        price: 1.5,
        imageKey: 'none',
      },
      {
        id: 'prod_merc_banana',
        name: 'Banana Ecuador',
        category: 'frutas_verduras',
        unit: '1 kg',
        price: 2.1,
        imageKey: 'none',
      },
    ],
  },
  {
    id: 'store_bodega_la_esquina',
    name: 'Bodega La Esquina',
    category: 'bodega',
    neighborhood: 'Calle Belgrano 185 · Barrio Norte',
    description: 'Productos diarios de almacén, lácteos, pan del día y bebidas frías al precio de mostrador.',
    imageKey: 'store_bodega',
    deliveryFee: 1.5,
    etaMinutes: 18,
    merchantName: 'Rosa Delgado',
    merchantPhone: '+5491145003344',
    merchantEmail: 'bodegalaesquina@gmail.com',
    products: [
      {
        id: 'prod_esq_leche',
        name: 'Leche Entera Fresca',
        category: 'lacteos_huevos',
        unit: '1 litro',
        price: 1.6,
        imageKey: 'cat_lacteos_pan',
      },
      {
        id: 'prod_esq_huevos',
        name: 'Huevos de Campo Colorados',
        category: 'lacteos_huevos',
        unit: '12 unidades',
        price: 3.4,
        imageKey: 'cat_lacteos_pan',
      },
      {
        id: 'prod_esq_arroz',
        name: 'Arroz Largo Fino',
        category: 'despensa',
        unit: '1 kg',
        price: 1.9,
        imageKey: 'cat_despensa',
      },
      {
        id: 'prod_esq_aceite',
        name: 'Aceite de Girasol / Oliva',
        category: 'despensa',
        unit: '900 ml',
        price: 4.5,
        imageKey: 'cat_despensa',
      },
      {
        id: 'prod_esq_pan',
        name: 'Pan Artesanal del Día',
        category: 'panaderia',
        unit: '1 pieza',
        price: 1.8,
        imageKey: 'none',
      },
    ],
  },
  {
    id: 'store_verduleria_sol_verde',
    name: 'Huerta Sol Verde',
    category: 'verduleria',
    neighborhood: 'Rivadavia 890 · Plaza Sur',
    description: 'Verduras de hoja, cítricos dulces, hierbas frescas y bolsones económicos familiares.',
    imageKey: 'cat_frutas_verduras',
    deliveryFee: 2.0,
    etaMinutes: 25,
    merchantName: 'Carlos Méndez',
    merchantPhone: '+5491145005566',
    merchantEmail: 'huertasolverde@gmail.com',
    products: [
      {
        id: 'prod_sol_naranja',
        name: 'Naranja para Jugo',
        category: 'frutas_verduras',
        unit: '2 kg',
        price: 2.6,
        imageKey: 'cat_frutas_verduras',
      },
      {
        id: 'prod_sol_zanahoria',
        name: 'Zanahoria Tierna',
        category: 'frutas_verduras',
        unit: '1 kg',
        price: 1.4,
        imageKey: 'none',
      },
      {
        id: 'prod_sol_limon',
        name: 'Limón Amarillo',
        category: 'frutas_verduras',
        unit: '1 kg',
        price: 1.8,
        imageKey: 'none',
      },
      {
        id: 'prod_sol_bolson',
        name: 'Bolsón Semanal 6 Verduras',
        category: 'frutas_verduras',
        unit: '5 kg surtidos',
        price: 8.5,
        imageKey: 'cat_frutas_verduras',
      },
    ],
  },
  {
    id: 'store_minimarket_don_pepe',
    name: 'Minimarket Don Pepe',
    category: 'minimarket',
    neighborhood: 'Mitre 612 · Estación',
    description: 'Despensa completa, café molido, pastas, limpieza del hogar y aguas minerales.',
    imageKey: 'cat_despensa',
    deliveryFee: 1.5,
    etaMinutes: 20,
    merchantName: 'José Paredes',
    merchantPhone: '+5491145007788',
    merchantEmail: 'minimarketdonpepe@gmail.com',
    products: [
      {
        id: 'prod_pepe_cafe',
        name: 'Café Molido Tostado Natural',
        category: 'despensa',
        unit: '250 g',
        price: 4.8,
        imageKey: 'cat_despensa',
      },
      {
        id: 'prod_pepe_fideos',
        name: 'Fideos Penne Rigate',
        category: 'despensa',
        unit: '500 g',
        price: 1.65,
        imageKey: 'cat_despensa',
      },
      {
        id: 'prod_pepe_agua',
        name: 'Agua Mineral Sin Gas',
        category: 'bebidas',
        unit: '2 litros',
        price: 1.35,
        imageKey: 'none',
      },
      {
        id: 'prod_pepe_queso',
        name: 'Queso Fresco Por Salut',
        category: 'lacteos_huevos',
        unit: '300 g',
        price: 3.1,
        imageKey: 'cat_lacteos_pan',
      },
    ],
  },
];

export async function seedStarterStores(ownerId: string): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const store of STARTER_STORES) {
    const storeRef = doc(db, 'stores', store.id);
    batch.set(storeRef, {
      name: store.name,
      category: store.category,
      neighborhood: store.neighborhood,
      description: store.description,
      imageKey: store.imageKey,
      customPhoto: '',
      deliveryFee: store.deliveryFee,
      etaMinutes: store.etaMinutes,
      isOpen: true,
      isActive: true,
      merchantUid: '',
      ownerId,
      createdAt: now,
      updatedAt: now,
    });

    const privateRef = doc(db, 'stores', store.id, 'private', 'contact');
    batch.set(privateRef, {
      storeId: store.id,
      merchantName: store.merchantName,
      merchantPhone: store.merchantPhone,
      merchantEmail: store.merchantEmail,
      updatedAt: now,
    });

    const linkRef = doc(db, 'merchantLinks', store.id);
    batch.set(linkRef, {
      storeId: store.id,
      merchantEmail: store.merchantEmail,
      updatedAt: now,
    });

    for (const prod of store.products) {
      const prodRef = doc(db, 'products', prod.id);
      batch.set(prodRef, {
        storeId: store.id,
        name: prod.name,
        category: prod.category,
        unit: prod.unit,
        price: prod.price,
        imageKey: prod.imageKey,
        customPhoto: '',
        inStock: true,
        isActive: true,
        ownerId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'stores/seed');
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import {supabase} from '../lib/supabase';
import {getActiveStoreId} from './storeContext';

export interface CustomConceptItem {
  id: string;
  name: string;
  price?: number;
}

const PRODUCT_EMOJI_RULES: Array<[string[], string]> = [
  [['huevo', 'cubeta'], '🥚'],
  [['chocolat', 'cacao', 'milo'], '🍫'],
  [['gallet', 'oreo', 'festival', 'taco'], '🍪'],
  [['empanada', 'bunuelo', 'dedito', 'pastel'], '🥟'],
  [['shampoo', 'champu', 'jabon', 'detergente', 'ariel', 'fab', 'aseo'], '🧼'],
  [['pan', 'pandebono', 'tostada', 'croissant', 'roscon', 'mogolla', 'calado'], '🍞'],
  [['arepa'], '🫓'],
  [['leche', 'yogur', 'kumis', 'bon yurt', 'avena'], '🥛'],
  [['queso', 'cuajada', 'mozzarella', 'campesino'], '🧀'],
  [['gaseosa', 'coca', 'pepsi', 'postobon', 'colombiana', 'manzana', 'sprite', 'soda', 'pony'], '🥤'],
  [['jugo', 'hit', 'nectar', 'tampico'], '🧃'],
  [['agua', 'cristal', 'brisa'], '💧'],
  [['cerveza', 'pola', 'aguila', 'poker', 'club colombia', 'costena', 'heineken'], '🍺'],
  [['vino', 'ron', 'aguardiente', 'licor', 'whisky'], '🍾'],
  [['cafe', 'tinto', 'nescafe', 'sello rojo', 'colcafe'], '☕'],
  [['frijol', 'frijo', 'lenteja', 'garbanzo'], '🫘'],
  [['maiz', 'mazorca'], '🌽'],
  [['arroz', 'grano'], '🍚'],
  [['pasta', 'espagueti', 'fideo', 'tallarin', 'macarron'], '🍝'],
  [['mantequilla', 'margarina', 'aceite'], '🧈'],
  [['panela', 'miel'], '🍯'],
  [['sal', 'salero'], '🧂'],
  [['azucar'], '🍬'],
  [['pollo', 'pechuga', 'muslo', 'ala'], '🍗'],
  [['carne', 'res', 'cerdo', 'chuleta', 'chorizo', 'salchicha', 'jamon', 'mortadela', 'salchichon'], '🥩'],
  [['pescado', 'atun', 'sardina', 'mojarra', 'trucha'], '🐟'],
  [['papa', 'yuca'], '🥔'],
  [['tomate'], '🍅'],
  [['cebolla', 'ajo'], '🧅'],
  [['aguacate'], '🥑'],
  [['banano', 'banana', 'platano'], '🍌'],
  [['naranja', 'limon', 'mandarina'], '🍊'],
  [['fresa', 'mora', 'frambuesa'], '🍓'],
  [['uva'], '🍇'],
  [['manzana', 'pera', 'fruta'], '🍎'],
  [['verdura', 'ensalada', 'zanahoria', 'lechuga', 'cilantro'], '🥗'],
  [['hamburguesa', 'perro', 'sandwich'], '🍔'],
  [['pizza'], '🍕'],
  [['papitas', 'mecato', 'chitos', 'doritos', 'de todito', 'platanitos', 'snack', 'pasaboca'], '🥨'],
  [['helado', 'paleta', 'crem helado'], '🍦'],
  [['torta', 'ponque', 'ramo', 'chocoramo', 'gansito'], '🍰'],
  [['dulce', 'bombon', 'chicle', 'caramelo', 'confite', 'gomita', 'mentas'], '🍬'],
  [['papel', 'higienico', 'servilleta', 'toalla'], '🧻'],
  [['escoba', 'trapero', 'limpido', 'cloro', 'desinfectante'], '🧹'],
  [['panal'], '👶'],
  [['cigarrillo', 'tabaco', 'mustang', 'boston', 'marlboro'], '🚬'],
  [['recarga', 'minuto', 'datos'], '📱'],
  [['hielo'], '🧊'],
  [['bolsa', 'mercado'], '🛍️'],
];

export function getProductEmoji(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!normalized) return '🛒';
  const words = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  for (const [keywords, emoji] of PRODUCT_EMOJI_RULES) {
    if (
      keywords.some(kw =>
        kw.includes(' ')
          ? normalized.includes(kw)
          : words.some(w => w === kw || (kw.length >= 4 && w.startsWith(kw))),
      )
    ) {
      return emoji;
    }
  }
  return '🛒';
}

const cacheKey = (storeId: string) => `@tenderito_custom_concepts_${storeId}`;

async function readLocalCache(storeId: string): Promise<CustomConceptItem[]> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocalCache(storeId: string, items: CustomConceptItem[]) {
  try {
    await AsyncStorage.setItem(cacheKey(storeId), JSON.stringify(items));
  } catch {
    // ignore cache error
  }
}

function mapRow(row: any): CustomConceptItem {
  return {
    id: String(row.id),
    name: String(row.name),
    price: row.price != null && Number(row.price) > 0 ? Number(row.price) : undefined,
  };
}

export async function fetchCustomConcepts(storeId?: string): Promise<CustomConceptItem[]> {
  const sid = storeId || (await getActiveStoreId());
  if (!sid) return [];

  try {
    const {data, error} = await supabase
      .from('store_custom_concepts')
      .select('id, name, price')
      .eq('store_id', sid)
      .order('created_at', {ascending: true});

    if (error) throw error;
    const mapped = (data ?? []).map(mapRow);
    await writeLocalCache(sid, mapped);
    return mapped;
  } catch {
    return readLocalCache(sid);
  }
}

export async function createCustomConcept(
  name: string,
  price?: number,
  storeId?: string,
): Promise<CustomConceptItem> {
  const sid = storeId || (await getActiveStoreId());
  if (!sid) {
    throw new Error('No se encontró una tienda activa.');
  }

  const cleanPrice = price && price > 0 ? Math.round(price) : null;
  const {data, error} = await supabase
    .from('store_custom_concepts')
    .insert({
      store_id: sid,
      name: name.trim(),
      price: cleanPrice,
    })
    .select('id, name, price')
    .single();

  if (error) {
    throw new Error(error.message || 'No se pudo guardar el ítem en Supabase.');
  }

  const created = mapRow(data);
  const current = await readLocalCache(sid);
  await writeLocalCache(sid, [...current, created]);
  return created;
}

export async function updateCustomConcept(
  id: string,
  name: string,
  price?: number,
  storeId?: string,
): Promise<CustomConceptItem> {
  const sid = storeId || (await getActiveStoreId());
  if (!sid) {
    throw new Error('No se encontró una tienda activa.');
  }

  const cleanPrice = price && price > 0 ? Math.round(price) : null;
  const {data, error} = await supabase
    .from('store_custom_concepts')
    .update({
      name: name.trim(),
      price: cleanPrice,
    })
    .eq('id', id)
    .eq('store_id', sid)
    .select('id, name, price')
    .single();

  if (error) {
    throw new Error(error.message || 'No se pudo actualizar el ítem en Supabase.');
  }

  const updated = mapRow(data);
  const current = await readLocalCache(sid);
  await writeLocalCache(
    sid,
    current.map(it => (it.id === id ? updated : it)),
  );
  return updated;
}

export async function deleteCustomConcept(
  id: string,
  storeId?: string,
): Promise<void> {
  const sid = storeId || (await getActiveStoreId());
  if (!sid) {
    throw new Error('No se encontró una tienda activa.');
  }

  const {error} = await supabase
    .from('store_custom_concepts')
    .delete()
    .eq('id', id)
    .eq('store_id', sid);

  if (error) {
    throw new Error(error.message || 'No se pudo eliminar el ítem en Supabase.');
  }

  const current = await readLocalCache(sid);
  await writeLocalCache(
    sid,
    current.filter(it => it.id !== id),
  );
}

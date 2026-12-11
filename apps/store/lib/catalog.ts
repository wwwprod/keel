export type Category = 'grinders' | 'kettles' | 'brewers' | 'espresso' | 'tools' | 'coffee';
export type Art =
  | 'grinder'
  | 'grinder-pro'
  | 'hand-grinder'
  | 'kettle'
  | 'stovetop-kettle'
  | 'dripper'
  | 'flat-dripper'
  | 'filters'
  | 'espresso'
  | 'scale'
  | 'press'
  | 'cold-brew'
  | 'bag';

export interface Product {
  sku: string;
  slug: string;
  name: string;
  category: Category;
  price: number;
  tagline: string;
  description: string;
  specs: Array<[string, string]>;
  care: string[];
  compatibility?: string;
  stock: 'in_stock' | 'low' | 'backorder';
  shipsBy?: string;
  art: Art;
  tile: string;
  accent: string;
  bestseller?: boolean;
}

export const CATEGORIES: Record<Category, string> = {
  grinders: 'Grinders',
  kettles: 'Kettles',
  brewers: 'Brewers',
  espresso: 'Espresso',
  tools: 'Scales & tools',
  coffee: 'Coffee',
};

export const PRODUCTS: Product[] = [
  {
    sku: 'GR-S1',
    slug: 'burr-grinder-s1',
    name: 'Burr Grinder S1',
    category: 'grinders',
    price: 149,
    tagline: 'Conical burrs, 40 settings, built for pour-over and drip.',
    description:
      'A compact electric grinder with 40mm hardened-steel conical burrs and 40 click settings. Even grounds for pour-over, drip and French press, with a quiet DC motor and a static-reducing catch cup.',
    specs: [
      ['Burrs', '40mm conical, hardened steel'],
      ['Settings', '40 steps (1 = fine, 40 = coarse)'],
      ['Hopper', '230 g'],
      ['Motor', '450 RPM DC'],
      ['Best for', 'Pour-over (14–20), drip (18–24), French press (30–36)'],
      ['Warranty', '2 years'],
    ],
    care: [
      'If grind output slows or stops, empty the hopper, remove the upper burr (twist counter-clockwise) and clear the chute with the included brush.',
      'Not designed for espresso: the finest setting is too coarse for most espresso machines.',
      'Run 10 g of grinder-cleaning pellets monthly. Never wash burrs with water.',
      'A clicking sound with no grinding usually means a stone or bean jam; unplug and clear the burrs.',
    ],
    stock: 'in_stock',
    art: 'grinder',
    tile: '#DCE5DB',
    accent: '#2F5D46',
    bestseller: true,
  },
  {
    sku: 'GR-PRO',
    slug: 'burr-grinder-pro',
    name: 'Burr Grinder Pro',
    category: 'grinders',
    price: 329,
    tagline: 'Stepless 64mm flat burrs, from espresso to cold brew.',
    description:
      'Flat 64mm burrs with stepless adjustment cover every method from espresso to cold brew. Single-dose design with a bellows to clear retained grounds, and a magnetic dosing cup that fits 58mm portafilters.',
    specs: [
      ['Burrs', '64mm flat, stainless'],
      ['Adjustment', 'Stepless (dial 0–10)'],
      ['Retention', '< 0.2 g with bellows'],
      ['Best for', 'Espresso (0.8–2.0), pour-over (5–7), cold brew (9–10)'],
      ['Warranty', '2 years'],
    ],
    care: [
      'Calibrate zero point after cleaning: close the burrs until they just touch while running, then set the dial to 0.',
      'Use the bellows after every dose to keep retention low.',
    ],
    compatibility: 'Dosing cup fits 58mm portafilters, including Espresso Machine Duo.',
    stock: 'low',
    art: 'grinder-pro',
    tile: '#D9DCE3',
    accent: '#2B3440',
  },
  {
    sku: 'GR-RIDGE',
    slug: 'ridge-hand-grinder',
    name: 'Ridge Hand Grinder',
    category: 'grinders',
    price: 119,
    tagline: 'Travel-ready hand grinder with 38mm steel burrs.',
    description:
      'An aluminium hand grinder with 38mm stainless conical burrs and an external adjustment ring with 60 clicks. Grinds 20 g for pour-over in about 40 seconds.',
    specs: [
      ['Burrs', '38mm conical, stainless'],
      ['Settings', '60 clicks, external ring'],
      ['Capacity', '25 g'],
      ['Weight', '540 g'],
      ['Warranty', '2 years'],
    ],
    care: ['Wipe burrs dry after use; do not submerge the body.', 'If the crank slips, tighten the top nut with the included hex key.'],
    stock: 'in_stock',
    art: 'hand-grinder',
    tile: '#E7E3DA',
    accent: '#3A3F3B',
  },
  {
    sku: 'KT-EL09',
    slug: 'electric-gooseneck-kettle',
    name: 'Electric Gooseneck Kettle',
    category: 'kettles',
    price: 89,
    tagline: 'Precise pour, temperature control from 105°F to 212°F.',
    description:
      'A 0.9 L gooseneck kettle with a counterbalanced handle, 1°F temperature control from 105°F to 212°F, and a 60-minute hold mode. The flow restrictor gives a steady, controllable pour.',
    specs: [
      ['Capacity', '0.9 L'],
      ['Temperature', '105–212°F in 1°F steps'],
      ['Hold', '60 minutes'],
      ['Power', '1200 W, 120 V'],
      ['Warranty', '2 years'],
    ],
    care: [
      'If the display shows E1, the kettle is empty or the base is wet. Dry the base and refill above the MIN line.',
      'If the kettle shuts off before boiling, descale with a 1:1 water and white vinegar solution, then rinse three times.',
      'Hold mode turns off automatically when the kettle is lifted for more than 2 minutes.',
    ],
    stock: 'in_stock',
    art: 'kettle',
    tile: '#DCE3E8',
    accent: '#1F2A33',
    bestseller: true,
  },
  {
    sku: 'KT-ST10',
    slug: 'stovetop-gooseneck-kettle',
    name: 'Stovetop Gooseneck Kettle',
    category: 'kettles',
    price: 45,
    tagline: 'Brushed steel, works on gas, electric and induction.',
    description: 'A 1.0 L brushed stainless kettle with a precision spout and a lid thermometer. Works on gas, electric and induction cooktops.',
    specs: [
      ['Capacity', '1.0 L'],
      ['Material', '18/8 stainless steel'],
      ['Cooktops', 'Gas, electric, induction'],
    ],
    care: ['Do not heat empty.', 'Hand wash only.'],
    stock: 'in_stock',
    art: 'stovetop-kettle',
    tile: '#E3E5E1',
    accent: '#59605B',
  },
  {
    sku: 'BR-CONE02',
    slug: 'ceramic-cone-dripper',
    name: 'Ceramic Cone Dripper',
    category: 'brewers',
    price: 28,
    tagline: 'A 02-size cone for one to two cups.',
    description: 'Glazed porcelain cone with spiral ribs and a single large opening. Uses #02 cone filters and brews one to two cups.',
    specs: [
      ['Size', '#02 (1–2 cups)'],
      ['Material', 'Porcelain'],
      ['Filters', '#02 cone paper filters'],
    ],
    care: ['Preheat with hot water before brewing.', 'Dishwasher safe.'],
    compatibility: 'Uses Cone Filters #02.',
    stock: 'in_stock',
    art: 'dripper',
    tile: '#EFE8CF',
    accent: '#2F5D46',
  },
  {
    sku: 'BR-FLAT',
    slug: 'flat-bottom-dripper',
    name: 'Flat-Bottom Dripper',
    category: 'brewers',
    price: 38,
    tagline: 'Stainless flat bed for an even, forgiving extraction.',
    description: 'A stainless steel flat-bottom brewer with three small holes for a forgiving, even extraction. Uses 185-size wave filters.',
    specs: [
      ['Material', 'Stainless steel'],
      ['Filters', '185 wave filters'],
      ['Yield', '1–2 cups'],
    ],
    care: ['Hand wash recommended.'],
    stock: 'in_stock',
    art: 'flat-dripper',
    tile: '#E3E5E1',
    accent: '#3A3F3B',
  },
  {
    sku: 'FL-CONE02',
    slug: 'cone-filters-02',
    name: 'Cone Filters #02',
    category: 'brewers',
    price: 8,
    tagline: '100 unbleached paper filters.',
    description: 'Oxygen-whitened #02 cone filters, 100 per pack. Rinse before brewing.',
    specs: [
      ['Count', '100'],
      ['Fits', '#02 cone drippers'],
    ],
    care: [],
    compatibility: 'Fits Ceramic Cone Dripper. Does not fit Flat-Bottom Dripper.',
    stock: 'in_stock',
    art: 'filters',
    tile: '#EFE8CF',
    accent: '#8A7A55',
  },
  {
    sku: 'ES-DUO',
    slug: 'espresso-machine-duo',
    name: 'Espresso Machine Duo',
    category: 'espresso',
    price: 649,
    tagline: 'PID-controlled single boiler with a commercial 58mm group.',
    description:
      'A single-boiler espresso machine with PID temperature control, a 58mm commercial portafilter, pre-infusion and a 360° steam wand. Heats up in 4 minutes.',
    specs: [
      ['Boiler', '350 ml single boiler, PID'],
      ['Portafilter', '58mm, commercial'],
      ['Pump', '15 bar vibratory with OPV set to 9 bar'],
      ['Heat-up', '4 minutes'],
      ['Warranty', '2 years'],
    ],
    care: [
      'If shots run too fast (under 20 s), grind finer; the Burr Grinder S1 cannot grind fine enough for espresso.',
      'If the steam wand sputters, purge it for 2 seconds before steaming and wipe it after each use.',
      'Descale every 2–3 months with citric-acid descaler; never use vinegar in this machine.',
      'A blinking red light means the water tank is low or not seated.',
    ],
    compatibility: 'Pairs with Burr Grinder Pro for espresso. Accepts 58mm tampers and baskets.',
    stock: 'backorder',
    shipsBy: 'Nov 12',
    art: 'espresso',
    tile: '#D9DCE3',
    accent: '#2B3440',
  },
  {
    sku: 'TL-SCALE',
    slug: 'precision-scale',
    name: 'Precision Scale',
    category: 'tools',
    price: 55,
    tagline: '0.1 g resolution with a built-in brew timer.',
    description: 'A water-resistant brew scale with 0.1 g resolution up to 2 kg, auto-start timer and USB-C charging.',
    specs: [
      ['Resolution', '0.1 g'],
      ['Capacity', '2 kg'],
      ['Battery', 'USB-C, ~30 hours'],
    ],
    care: ['If the reading drifts, recalibrate: hold TARE for 5 s with nothing on the scale, then place a 500 g weight.'],
    stock: 'in_stock',
    art: 'scale',
    tile: '#DCE3E8',
    accent: '#1F2A33',
  },
  {
    sku: 'BR-PRESS',
    slug: 'french-press',
    name: 'French Press 1 L',
    category: 'brewers',
    price: 39,
    tagline: 'Double-wall steel keeps coffee hot for an hour.',
    description: 'A double-wall stainless French press with a two-stage mesh filter for a cleaner cup.',
    specs: [
      ['Capacity', '1 L'],
      ['Material', 'Double-wall stainless'],
    ],
    care: ['Disassemble the filter stack to clean it weekly.'],
    stock: 'in_stock',
    art: 'press',
    tile: '#E7E3DA',
    accent: '#3A3F3B',
  },
  {
    sku: 'BR-COLD',
    slug: 'cold-brew-jar',
    name: 'Cold Brew Jar',
    category: 'brewers',
    price: 32,
    tagline: '1.5 L glass jar with a fine steel filter.',
    description: 'Brew up to 1.5 L of cold brew concentrate. Fine stainless filter, airtight lid, fits in a fridge door.',
    specs: [['Capacity', '1.5 L']],
    care: ['Steep 14–18 hours in the fridge at a 1:8 ratio.'],
    stock: 'in_stock',
    art: 'cold-brew',
    tile: '#DCE5DB',
    accent: '#2F5D46',
  },
  {
    sku: 'CF-HOUSE',
    slug: 'house-blend',
    name: 'House Blend',
    category: 'coffee',
    price: 17,
    tagline: 'Chocolate, toasted almond, a little cherry. 12 oz.',
    description: 'Our everyday blend of Brazil and Colombia, roasted medium. Great as drip, French press or espresso.',
    specs: [
      ['Roast', 'Medium'],
      ['Origin', 'Brazil, Colombia'],
      ['Size', '12 oz whole bean'],
    ],
    care: ['Roasted to order on Mondays and Thursdays.'],
    stock: 'in_stock',
    art: 'bag',
    tile: '#EFE8CF',
    accent: '#5B3A1E',
    bestseller: true,
  },
  {
    sku: 'CF-GUJI',
    slug: 'ethiopia-guji',
    name: 'Ethiopia Guji',
    category: 'coffee',
    price: 21,
    tagline: 'Bergamot, peach, black tea. 12 oz.',
    description: 'A washed heirloom lot from the Guji zone, roasted light for pour-over.',
    specs: [
      ['Roast', 'Light'],
      ['Process', 'Washed'],
      ['Size', '12 oz whole bean'],
    ],
    care: ['Best 7–30 days after roast.'],
    stock: 'in_stock',
    art: 'bag',
    tile: '#E9E0EC',
    accent: '#4B3357',
  },
  {
    sku: 'CF-DECAF',
    slug: 'decaf-colombia',
    name: 'Decaf Colombia',
    category: 'coffee',
    price: 18,
    tagline: 'Sugarcane-process decaf. Caramel and red apple. 12 oz.',
    description: 'Naturally decaffeinated with sugarcane ethyl acetate. Medium roast.',
    specs: [
      ['Roast', 'Medium'],
      ['Size', '12 oz whole bean'],
    ],
    care: [],
    stock: 'in_stock',
    art: 'bag',
    tile: '#DCE3E8',
    accent: '#1F3A5B',
  },
];

export function productBySlug(slug: string) {
  return PRODUCTS.find((p) => p.slug === slug) ?? null;
}

export function productBySku(sku: string) {
  return PRODUCTS.find((p) => p.sku === sku) ?? null;
}

export function searchProducts(query: string, limit = 5): Product[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1);
  const scored = PRODUCTS.map((p) => {
    const hay = `${p.name} ${p.category} ${p.tagline} ${p.description} ${p.specs.map((s) => s.join(' ')).join(' ')} ${p.compatibility ?? ''}`.toLowerCase();
    const score = words.reduce((acc, w) => acc + (hay.includes(w) ? (p.name.toLowerCase().includes(w) ? 3 : 1) : 0), 0);
    return { p, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.p);
}

export const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

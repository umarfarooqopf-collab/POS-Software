// Downloads the menu photos (Unsplash License: free to use, no permission needed) into client/public/menu/
// as 600x450 WebP, and writes client/public/menu/CREDITS.md and client/src/lib/menuArt.ts.
//   node scripts/menu-photos.mjs          (skips files that already exist)
//   node scripts/menu-photos.mjs --force  (downloads everything again)
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'client/public/menu');
const force = process.argv.includes('--force');

// [file, label, unsplash photo id, unsplash page slug, photographer]
export const PHOTOS = [
  ['food', 'Generic food (fallback)', '1555939594-58d7cb561ad1', 'grilled-meat-and-vegetable-on-the-table-UC0HZdUitWY', 'Victoria Shes'],
  // deals
  ['deal-solo-1', 'Solo deal 1', '1561758033-d89a9ad46330', 'burger-with-fries-8l8Yl2ruUsg', 'Jonathan Borba'],
  ['deal-solo-2', 'Solo deal 2', '1594212699903-ec8a3eca50f5', 'burger-with-lettuce-and-fries-PxJ9zkM2wdA', 'Mike'],
  ['deal-solo-3', 'Solo deal 3', '1767065626922-c3928cabbe27', 'burgers-and-fries-with-assorted-toppings-on-wooden-table-xB_A5kbLrQ8', 'Diego Arenas de Rodrigo'],
  ['deal-burger-1', 'Burger deal 1', '1760533536289-9e4106eaf62e', 'fried-chicken-sandwich-with-coleslaw-and-fries-AUans2OhgQk', 'Tomi Saputra'],
  ['deal-burger-2', 'Burger deal 2', '1703219342329-fce8488cf443', 'a-chicken-sandwich-on-a-plate-next-to-a-basket-of-fries-8JklXjB2X3w', 'Hybrid Storytellers'],
  ['deal-burger-3', 'Burger deal 3', '1783068988440-f6ecb5414b15', 'fried-chicken-sandwich-and-a-yellow-drink-on-a-counter-dDHbeLG9DkM', 'Jonathan Majam'],
  ['deal-combo', 'Combo deal', '1606149059549-6042addafc5a', 'burger-with-lettuce-and-fries-on-brown-wooden-table-DspT8Smoc0k', 'Eiliv Aceron'],
  ['deal-chinese-1', 'Chinese deal 1', '1634864572865-1cf8ff8bd23d', 'a-plate-of-noodles-with-broccoli-and-other-vegetables-grDcbeK2MRY', 'Focused on You'],
  ['deal-chinese-2', 'Chinese deal 2', '1634864572872-a01c21e388d4', 'three-plates-of-food-on-a-wooden-table-e2-SLgEmzyg', 'Focused on You'],
  ['deal-chinese-3', 'Chinese platter', '1780375578961-ef93d67592a8', 'assortment-of-traditional-chinese-dishes-on-a-dark-table-lqeN1qxdIbE', 'jason hu'],
  ['deal-pizza-1', 'Pizza deal 1', '1769521140317-5c6dcd1266e7', 'three-pizzas-and-a-drink-on-a-wooden-table-8j_EY14_szY', 'Oksana Demenko'],
  ['deal-pizza-2', 'Pizza deal 2', '1613564834361-9436948817d1', 'pizza-on-brown-wooden-round-tray-Nq9KlQTTEbQ', 'Sahal Hameed'],
  ['deal-pizza-3', 'Pizza deal 3', '1541745537411-b8046dc6d66c', 'pepperoni-pizza-uU0Anw-8Vsg', 'Fatima Akram'],
  // soups
  ['soup-chicken-corn', 'Chicken corn soup', '1781332152789-2165582fddb6', 'a-bowl-of-creamy-yellow-corn-soup-and-fresh-vegetables-Fzh1okskWTQ', 'Zayed Ahmed Zadu'],
  ['soup-special', 'Special soup', '1665593998976-d957f2827fe7', 'a-bowl-of-soup-with-a-spoon-7ax3l4quF-M', "Keesha's Kitchen"],
  ['soup-hot-sour', 'Hot & sour soup', '1613844237701-8f3664fc2eff', 'soup-with-green-leaf-on-black-ceramic-bowl-cToNEm70cvE', 'Max Griss'],
  // wings & strips
  ['wings-crispy-hot', 'Crispy hot wings', '1608039755401-742074f0548d', 'fried-chicken-on-black-plate-R-7_ErUOLxw', 'Scott Eckersley'],
  ['wings-honey-chilli', 'Honey chilli wings', '1642497394376-74bf7c38ab23', 'a-close-up-of-a-plate-of-food-with-chicken-wings-BaKVa_SIs2s', 'Karyna Panchenko'],
  ['wings-buffalo', 'Buffalo wings', '1567620832903-9fc6debc209f', 'buffalo-chicken-wings-appetizer-gE28aTnlqJA', 'Chad Montano'],
  ['strips-crispy-hot', 'Crispy hot strips', '1605291581926-df4bf7ee3e89', 'fried-chicken-on-white-ceramic-plate-Dr3vO9qZs6Y', 'logan jeffrey'],
  ['strips-honey-chilli', 'Honey chilli strips', '1619019187211-adf2f6119afd', 'fried-chicken-on-brown-wooden-chopping-board-T1IKasSmrEg', 'Israel Albornoz'],
  ['strips-buffalo', 'Buffalo strips', '1647724394693-2c93af726785', 'a-plate-of-fried-food-next-to-a-cup-of-sauce-iGQRdE2WSVI', 'Samuel Isaacs'],
  // starters
  ['nuggets', 'Chicken nuggets', '1562967914-608f82629710', 'fried-chicken-with-dip-P_z_xlMGuEk', 'Léo Roza'],
  ['fries-plain', 'Plain fries', '1630384060421-cb20d0e0649d', 'a-basket-of-french-fries-sitting-on-top-of-a-wooden-table-ChXHveqrb28', 'Mitchell Luo'],
  ['fries-pizza', 'Pizza fries', '1639744210631-209fce3e256c', 'a-person-holding-a-tray-of-fries-with-cheese-and-other-toppings-4Z9mJ2wIqLk', 'Jay Gajjar'],
  ['fries-crunchy', 'Crunchy fries', '1762303441992-ab59156602a4', 'basket-of-crispy-seasoned-french-fries-8gxC6aRytBE', 'Henn Lee'],
  ['fries-loaded', 'Loaded fries', '1771818708792-d671ae9b4b46', 'french-fries-topped-with-cheese-and-meat-xy7BK6oDD2s', 'Christopher Stites'],
  // pasta
  ['pasta-crunchy', 'Crunchy pasta', '1551183053-bf91a1d81141', 'cooked-pasta-v2z6Yhp_6Gc', 'amirali mirhashemian'],
  ['pasta-alfredo', 'Alfredo pasta', '1768668053140-f589ed4bef31', 'fettuccine-alfredo-pasta-with-parsley-garnish-S9VyNETmOlw', 'engin akyurt'],
  ['pasta-penne', 'Penne pasta', '1621996346565-e3dbc646d9a9', 'penne-pasta-with-meat-sauce-flFd8L7_B3g', 'Ben Lei'],
  // burgers
  ['burger-zinger', 'Zinger burger', '1637710847214-f91d99669e18', 'a-fried-chicken-sandwich-on-a-wooden-table-UDYjeBwFZf8', 'Sultan Abdulrazzaq'],
  ['burger-patty', 'Patty burger', '1568901346375-23c9450c58cd', 'burger-with-lettuce-and-tomatoes-sc5sTPMrVfk', 'amirali mirhashemian'],
  ['burger-monster', 'Monster burger', '1572802419224-296b0aeee0d9', 'double-patty-cheeseburger-jh5XyK4Rr3Y', 'amirali mirhashemian'],
  ['burger-afghani-sausage', 'Afghani sausage burger', '1553979459-d2229ba7433b', 'closeup-photo-of-burger-on-brown-surface-88YAXjnpvrM', 'amirali mirhashemian'],
  ['burger-afghani-zinger', 'Afghani zinger burger', '1692737349870-e3bfc704ebf9', 'a-chicken-sandwich-with-lettuce-and-mayonnaise-on-a-black-background-VFVnZfogE7s', 'David Foodphototasty'],
  ['burger-afghani-tikka', 'Afghani tikka burger', '1513185158878-8d8c2a2a3da3', 'bread-with-patty-and-sliced-tomato-and-lettuce-burger-OvNsLemoVEw', 'Haseeb Jamil'],
  ['burger-crunch', 'Crunch burger', '1606755962773-d324e0a13086', 'burger-on-white-and-red-paper-5nvt9BrLaAc', 'Eiliv Aceron'],
  ['burger-tower', 'Tower burger', '1607013251379-e6eecfffe234', 'double-cheeseburger-with-pickles-pu6b4yIlQF4', 'Eiliv Aceron'],
  ['burger-honey-chilli', 'Honey chilli burger', '1671106571674-a89083d27e60', 'sesame-seed-chicken-sandwich-with-lettuce-and-tomato', 'amin ramezani'],
  ['burger-buffalo', 'Buffalo burger', '1761515397046-44035db91504', 'a-crispy-chicken-burger-with-french-fries-Omyk3J_LPfk', 'Allen Y'],
  // rolls & wraps
  ['shawarma-chicken', 'Chicken shawarma', '1529006557810-274b9b2fc783', 'beef-shawarma-SNLfVYmL8os', 'Alexander Mils'],
  ['shawarma-zinger', 'Zinger shawarma', '1760888548893-bc2f7e09e972', 'hand-holding-a-wrapped-food-item-with-decorative-paper-YDSWdXBaFdI', 'Rodrigo Rodrigues | WOLF Λ R T'],
  ['shawarma-malai-boti', 'Malai boti shawarma', '1662116765994-1e4200c43589', 'a-sandwich-on-a-plate-TvcjBk5y0wU', 'Eugene Kucheruk'],
  ['roll-zinger-paratha', 'Zinger paratha roll', '1719282431565-3b30bb7d2658', 'a-burrito-with-meat-and-vegetables-on-a-cutting-board-_JIRNUeDGy8', 'Bayuaji Abiyu'],
  ['roll-chicken-paratha', 'Chicken paratha roll', '1719282431723-9d0f4370d4bc', 'a-cut-in-half-sandwich-sitting-on-top-of-a-cutting-board-xq04aTV-LVk', 'Bayuaji Abiyu'],
  ['roll-malai-boti-paratha', 'Malai boti paratha roll', '1699728088614-7d1d4277414b', 'a-person-holding-a-sandwich-with-meat-and-vegetables-sPmF7MNzdnU', 'Yoad Shejtman'],
  ['wrap-zinger', 'Zinger wrap', '1626700051175-6818013e1d4f', 'white-and-brown-food-on-white-ceramic-plate-Spp1G283dow', 'Max Griss'],
  ['wrap-turkish', 'Turkish wrap', '1778168199427-4e839943d20f', 'three-meat-and-lettuce-wraps-stacked-on-a-table-UmnvfuGPIuE', 'Yosia Cahyana'],
  ['wrap-special', 'Special wrap', '1762284513008-08f897ff5041', 'wrap-with-fries-and-orange-juice-VmTsKvTc6Yk', 'CALEBE SOUSA'],
  // grilled
  ['grilled-chicken', 'Grilled chicken', '1777891258069-454e66f8bedc', 'grilled-chicken-with-vegetables-and-flatbread-on-a-plate-Xfq9nVqVl7Y', 'Husien Bisky'],
  // chinese
  ['rice-fried', 'Fried rice', '1603133872878-684f208fb84b', 'fried-rice-with-peas-and-carrots-rQX9eVpSFz8', 'Christopher Alvarenga'],
  ['rice-chicken-fried', 'Chicken fried rice', '1512058564366-18510be2db19', 'bowl-of-fried-rice-oT7_v-I0hHg', 'Annie Spratt'],
  ['chowmein', 'Chicken chowmein', '1585032226651-759b368d7246', 'stir-fried-noodles-with-vegetables-wEBg_pYtynw', 'Orijit Chatterjee'],
  ['manchurian', 'Manchurian with rice', '1603496987351-f84a3ba5ec85', 'brown-and-green-food-on-gray-tray-hEMOwugpjJk', 'Dr Muhammad Amer'],
  ['chilli-dry', 'Chicken chilli dry', '1710508774177-7ac2f3492675', 'a-white-plate-topped-with-meat-covered-in-sauce-7NEGLCTAMzg', 'Sxanghai Joe'],
  // sandwiches
  ['sandwich-club', 'Club sandwich', '1553909489-cd47e0907980', 'sandwich-on-white-surface-IZ0LRt1khgM', 'Mae Mu'],
  ['sandwich-bbq', 'BBQ sandwich', '1709689156424-16fe0e05b47b', 'a-grilled-sandwich-on-a-plate-with-a-bowl-of-dipping-sauce-nU8e2R6RaI0', 'Shuvro Mojumder'],
  ['sandwich-chicken-fries', 'Chicken fries sandwich', '1676300184084-de35d56a9a70', 'a-white-plate-topped-with-a-cut-in-half-sandwich-and-fries-oBWEb-lAI60', 'Orkun Orcan'],
  ['sandwich-mix', 'Mix chicken sandwich', '1785960072741-a049c641f795', 'two-halves-of-a-crispy-chicken-sandwich-with-fresh-vegetables-RoaTBYTfYw4', 'Monaz Hastam'],
  // pizza
  ['pizza-chicken-tikka', 'Chicken tikka pizza', '1565299624946-b28f40a0ae38', 'pizza-on-chopping-board-MqT0asuoIcU', 'Chad Montano'],
  ['pizza-fajita', 'Fajita pizza', '1788600018968-f759dbe30c9a', 'vegetable-pizza-with-peppers-and-jalapenos-dUIdbLLEefo', 'Zoshua Colah'],
  ['pizza-cheese-lover', 'Cheese lover pizza', '1513104890138-7c749659a591', 'cheese-pizza-with-tomatoes-and-rosemary-MQUqbmszGGM', 'Ivan Torres'],
  ['pizza-creamy-melt', 'Creamy melt pizza', '1769458313988-2cd932ab2777', 'a-slice-of-pizza-with-melted-cheese-being-lifted-RqciGS0ypi0', 'Brelyn Bashrum'],
  ['pizza-special', 'Special pizza', '1604382354936-07c5d9983bd3', 'pizza-with-sausage-and-mushrooms-a66sGfOnnqQ', 'Shourav Sheikh'],
  ['pizza-kabab-stuff', 'Kabab stuff pizza', '1593504049359-74330189a345', 'close-up-photo-of-pizza-with-cheese-D3Mag4BKqns', 'Pablo Pacheco'],
  ['pizza-crown-crust', 'Crown crust pizza', '1574071318508-1cdbab80d002', 'round-cooked-pizza-x00CzBt4Dfk', 'Aurélien Lemasson-Théobald'],
  // drinks
  ['mint-margarita', 'Mint margarita', '1555949366-819808d99159', 'lemon-juice-in-glass-with-mint-herb-cLmCH3aygHk', 'Pixzolo Photography'],
  ['shake-mango', 'Mango shake', '1623065422902-30a2d299bbe4', 'a-glass-filled-with-a-smoothie-next-to-a-mango-KlVIYmGVRQ8', 'Julia Zyablova'],
  ['shake-oreo', 'Oreo shake', '1572490122747-3968b75cc699', 'chocolate-cookie-frappe-4FujjkcI40g', 'Victor Rutka'],
  ['shake-banana', 'Banana shake', '1685967836529-b0e8d6938227', 'a-banana-smoothie-in-a-glass-next-to-a-plate-of-sliced-bananas-JfWhrxbmF-U', 'Elena Leya'],
  ['tea-special', 'Special tea', '1561336526-2914f13ceb36', 'full-filled-liquid-mug-zI27XpN1GdA', 'René Porter'],
  ['water-small', 'Mineral water 500ml', '1561041695-d2fadf9f318c', 'white-and-blue-labeled-disposable-bottled-water-g016_NJoOUk', 'Noppadon Manadee'],
  ['water-large', 'Mineral water 1.5L', '1523362628745-0c100150b504', 'clear-drinking-bottle-filled-with-water-N-MqWXXZvNY', 'Steve A Johnson'],
  ['drink-regular', 'Regular drink', '1629654613528-5d0a2e4166de', 'clear-drinking-glass-with-ice-and-black-liquid-i597Mg_WSPw', 'Qasim Malick'],
  ['drink-500', 'Cold drink 500ml', '1648569883125-d01072540b4c', 'a-bottle-of-soda-aJ8CYMhemc8', 'Ivan Yerokhin'],
  ['drink-can', 'Cold drink can', '1622483767028-3f66f32aef97', 'coca-cola-cans-on-ice-wQFmDhrvVSs', 'James Yarema'],
  ['drink-1l', 'Cold drink 1L', '1624552184280-9e9631bbeee9', 'coca-cola-bottle-beside-drinking-glass-Qvnohn4GyJA', 'Andrey Ilkevich'],
  ['drink-1500', 'Cold drink 1.5L', '1594971475674-6a97f8fe8c2b', 'coca-cola-bottles-on-black-table-qy4vrr2qi3M', "Alessandro D'Antonio"],
  ['drink-2250', 'Cold drink 2.25L', '1773188243488-702914547143', 'cola-pouring-into-a-glass-with-ice-uurg0rkdNjE', 'Brandee Taylor'],
];

const exists = (p) => access(p).then(() => true, () => false);

async function main() {
  await mkdir(outDir, { recursive: true });
  let got = 0, kept = 0;
  const failed = [];
  for (const [file, , id] of PHOTOS) {
    const dest = join(outDir, `${file}.webp`);
    if (!force && (await exists(dest))) { kept++; continue; }
    const url = `https://images.unsplash.com/photo-${id}?w=600&h=450&fit=crop&crop=entropy&fm=webp&q=62`;
    try {
      const res = await fetch(url);
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.startsWith('image/')) throw new Error(`${res.status} ${type}`);
      await writeFile(dest, Buffer.from(await res.arrayBuffer()));
      got++;
    } catch (e) {
      failed.push(`${file}: ${e.message}`);
    }
  }

  const credits = [
    '# Menu photo credits',
    '',
    'All photos are from [Unsplash](https://unsplash.com) and used under the [Unsplash License](https://unsplash.com/license)',
    '(free for commercial use; attribution is not required but given here with thanks).',
    'Resized to 600x450 WebP by Unsplash\'s image service. Regenerate with `node scripts/menu-photos.mjs --force`.',
    '',
    '| File | Photo | Photographer |',
    '|---|---|---|',
    ...PHOTOS.map(([file, label, , slug, by]) => `| ${file}.webp | [${label}](https://unsplash.com/photos/${slug}) | ${by.replace(/\|/g, '/')} |`),
    '',
  ].join('\n');
  await writeFile(join(outDir, 'CREDITS.md'), credits);

  const ts = [
    '// Generated by scripts/menu-photos.mjs: built-in menu photos admins can pick from.',
    'export const MENU_ART: { url: string; label: string }[] = [',
    ...PHOTOS.map(([file, label]) => `  { url: '/menu/${file}.webp', label: ${JSON.stringify(label)} },`),
    '];',
    "export const FALLBACK_PHOTO = '/menu/food.webp';",
    '',
  ].join('\n');
  await writeFile(join(root, 'client/src/lib/menuArt.ts'), ts);

  console.log(`downloaded ${got}, already had ${kept}, failed ${failed.length}`);
  for (const f of failed) console.log('  FAILED', f);
  if (failed.length) process.exitCode = 1;
}

main();

import type { CropType, Species } from '../db/types'

/**
 * The species and crop icons of the redesign (public/icons, docs/REDESIGN.md): a 32px flat
 * picture in a 44px `--tile` box, in place of the two-letter initials the avatars used to show.
 *
 * Animals and batches are named by their species. A crop is named by its crop type: the built-in
 * types map by their English name, and a type the farmer added falls back to the picture of its
 * shape — a tree for a grove, grass for fodder, paddy for a season.
 */
const CROP_ICONS: Record<string, string> = {
  coconut: 'coconut',
  banana: 'banana',
  paddy: 'paddy',
  groundnut: 'groundnut',
  maize: 'maize',
  sugarcane: 'sugarcane',
  brinjal: 'brinjal',
  tomato: 'tomato',
  mango: 'mango',
  'co-4 grass': 'co4-grass',
  'co4 grass': 'co4-grass',
  sorghum: 'sorghum',
  azolla: 'azolla',
}

export function speciesIcon(species: Species): string {
  return `/icons/${species === 'crop' ? 'paddy' : species}.svg`
}

export function cropIcon(type: Pick<CropType, 'name' | 'shape'> | undefined): string {
  const byName = type && CROP_ICONS[type.name.trim().toLowerCase()]
  if (byName) return `/icons/${byName}.svg`
  return `/icons/${type?.shape === 'standing' ? 'tree' : type?.shape === 'fodder' ? 'co4-grass' : 'paddy'}.svg`
}

/**
 * The icon in its tile. `done` greys it out (a pen already fed, an animal that has left);
 * `hero` draws the tile on the dark hero card; `photo` shows a picture instead when there is one.
 */
export function IconTile({
  src,
  done,
  hero,
  size,
  children,
}: {
  src: string
  done?: boolean
  hero?: boolean
  size?: 'sm' | 'lg'
  children?: React.ReactNode
}) {
  return (
    <span className={'tile-icon' + (done ? ' done' : '') + (hero ? ' on-hero' : '') + (size ? ' ' + size : '')}>
      {children ?? <img src={src} alt="" width={32} height={32} />}
    </span>
  )
}

export function SpeciesIcon({
  species,
  ...rest
}: {
  species: Species
  done?: boolean
  hero?: boolean
  size?: 'sm' | 'lg'
}) {
  return <IconTile src={speciesIcon(species)} {...rest} />
}

export function CropIcon({
  type,
  ...rest
}: {
  type: Pick<CropType, 'name' | 'shape'> | undefined
  done?: boolean
  hero?: boolean
  size?: 'sm' | 'lg'
}) {
  return <IconTile src={cropIcon(type)} {...rest} />
}

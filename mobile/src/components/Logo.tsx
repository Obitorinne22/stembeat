// The one place that says what the app's logo is. Screens draw <Logo> and <LogoAvatar>, never the mark
// itself, so the new Bess Music logo (being drawn) is swapped in here alone. Until then it is the dotted
// mask, which follows the light or dark theme by itself.
import { Mask, MaskAvatar, maskHeight } from './Mask';

export { Wordmark } from './Wordmark';

export const Logo = Mask;
export const LogoAvatar = MaskAvatar;
export const logoHeight = maskHeight;

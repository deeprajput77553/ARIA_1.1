import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ShieldAlertIconProps extends AnimatedIconProps {}

export function ShieldAlertIcon(props: ShieldAlertIconProps) {
    return <AnimatedIcon {...props} iconName="shield-alert" markup={'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path class="kinetic-glyph" d="M12 8v4"/><path d="M12 16h.01"/>'} />;
}

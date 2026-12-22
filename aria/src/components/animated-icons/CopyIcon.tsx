import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CopyIconProps extends AnimatedIconProps {}

export function CopyIcon(props: CopyIconProps) {
    return <AnimatedIcon {...props} iconName="copy" markup={'<rect class="kinetic-glyph" x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'} />;
}

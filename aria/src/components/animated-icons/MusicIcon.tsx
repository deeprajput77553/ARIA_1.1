import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MusicIconProps extends AnimatedIconProps {}

export function MusicIcon(props: MusicIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="music"
            markup={"<g class=\"mug\"><path d=\"M9 18V6l10-2v12\"/><circle class=\"mua\" cx=\"6.5\" cy=\"18\" r=\"2.5\"/><circle class=\"mub ac\" cx=\"16.5\" cy=\"16\" r=\"2.5\"/></g>"}
        />
    );
}

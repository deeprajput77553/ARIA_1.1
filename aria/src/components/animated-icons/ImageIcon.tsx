import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ImageIconProps extends AnimatedIconProps {}

export function ImageIcon(props: ImageIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="image"
            markup={"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"3.5\"/><path class=\"im-m dr\" pathLength=\"1\" d=\"m3.5 17 5-5.5 4 4 3-3 5 5\"/><circle class=\"im-s fa\" cx=\"16.5\" cy=\"9\" r=\"1.7\"/><path class=\"im-p ac\" d=\"M8.5 7.5v3M7 9h3\"/>"}
        />
    );
}

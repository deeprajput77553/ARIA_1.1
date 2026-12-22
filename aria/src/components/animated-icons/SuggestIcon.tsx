import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SuggestIconProps extends AnimatedIconProps {}

export function SuggestIcon(props: SuggestIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="suggest"
            markup={"<path d=\"M3 8h7M3 17.5h6\"/><path class=\"au-g ac\" d=\"M10 8h7\"/><rect class=\"au-k\" x=\"12.5\" y=\"13.5\" width=\"8.5\" height=\"7\" rx=\"2\"/><path d=\"m15 17 3 0m-1-1 1 1-1 1\"/>"}
        />
    );
}

import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SearchIconProps extends AnimatedIconProps {}

export function SearchIcon(props: SearchIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="search"
            markup={"<g class=\"s-g\"><circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path class=\"s-h dr\" pathLength=\"1\" d=\"m20 20-4.4-4.4\"/><circle class=\"s-c ac\" pathLength=\"1\" cx=\"11\" cy=\"11\" r=\"6.5\"/><path class=\"s-gl ac\" d=\"M8.3 10.5a3 3 0 0 1 2.3-2.3\"/></g>"}
        />
    );
}

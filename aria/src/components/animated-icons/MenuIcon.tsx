import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MenuIconProps extends AnimatedIconProps {}

export function MenuIcon(props: MenuIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="menu"
            markup={"<path class=\"m1\" d=\"M4 6h16\"/><path class=\"m2 ac\" d=\"M4 12h16\"/><path class=\"m3\" d=\"M4 18h16\"/>"}
        />
    );
}

import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CartIconProps extends AnimatedIconProps {}

export function CartIcon(props: CartIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="cart"
            markup={"<g class=\"ct-g\"><path d=\"M3 4h2.5l2 10h9.5l2-7H7\"/><circle cx=\"9.5\" cy=\"18.5\" r=\"1.4\"/><circle cx=\"16\" cy=\"18.5\" r=\"1.4\"/></g><rect class=\"ct-i ac\" x=\"9.5\" y=\"7.5\" width=\"4.5\" height=\"4.5\" rx=\"1\"/>"}
        />
    );
}

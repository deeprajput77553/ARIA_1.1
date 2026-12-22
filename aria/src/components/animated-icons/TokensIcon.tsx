import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface TokensIconProps extends AnimatedIconProps {}

export function TokensIcon(props: TokensIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="tokens"
            markup={"<rect class=\"tq\" x=\"3\" y=\"5\" width=\"7\" height=\"5\" rx=\"2\"/><rect class=\"tq ac\" style=\"--d:.15s\" x=\"12\" y=\"5\" width=\"9\" height=\"5\" rx=\"2\"/><rect class=\"tq\" style=\"--d:.3s\" x=\"3\" y=\"13\" width=\"10\" height=\"5\" rx=\"2\"/><rect class=\"tq ac\" style=\"--d:.45s\" x=\"15\" y=\"13\" width=\"6\" height=\"5\" rx=\"2\"/>"}
        />
    );
}

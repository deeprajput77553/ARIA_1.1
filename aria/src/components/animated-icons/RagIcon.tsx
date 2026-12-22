import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface RagIconProps extends AnimatedIconProps {}

export function RagIcon(props: RagIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="rag"
            markup={"<path d=\"M6 3h8l4 4v14H6z\"/><path d=\"M14 3v4h4\"/><path d=\"M9 11h6M9 14.5h6M9 18h3\"/><rect class=\"rg-b ac\" x=\"7.5\" y=\"9.5\" width=\"9\" height=\"3\" rx=\"1.5\"/>"}
        />
    );
}

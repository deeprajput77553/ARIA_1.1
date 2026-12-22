import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface EditfileIconProps extends AnimatedIconProps {}

export function EditfileIcon(props: EditfileIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="editfile"
            markup={"<path class=\"x6-c ac\" d=\"M7 4v16M5 4h4M5 20h4\"/><rect class=\"x6-g\" x=\"11\" y=\"8\" width=\"9\" height=\"3\" rx=\"1.5\"/><rect class=\"x6-g\" style=\"--d:.25s\" x=\"11\" y=\"13\" width=\"6\" height=\"3\" rx=\"1.5\"/>"}
        />
    );
}

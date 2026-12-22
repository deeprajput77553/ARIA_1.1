import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SavedIconProps extends AnimatedIconProps {}

export function SavedIcon(props: SavedIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="saved"
            markup={"<path class=\"sv-b\" d=\"M6 3.5h12v17l-6-4.5-6 4.5z\"/><path class=\"sv-k ac dr\" pathLength=\"1\" d=\"m9.2 9.5 2 2 3.6-3.8\"/>"}
        />
    );
}

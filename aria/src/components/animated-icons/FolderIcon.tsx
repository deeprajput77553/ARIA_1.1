import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface FolderIconProps extends AnimatedIconProps {}

export function FolderIcon(props: FolderIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="folder"
            markup={"<path d=\"M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><path class=\"fop ac\" d=\"M7 11V8.8h8V11\"/><path class=\"fof\" d=\"M3 11.5h18l-1.2 6.5a2 2 0 0 1-2 1.8H6.2a2 2 0 0 1-2-1.8z\"/>"}
        />
    );
}

import { CardsList } from '../screens/cards-list';
import { canShareFiles, sharePicture } from '../share-picture';

export const DriverCardsScreen = () => <CardsList driver sharePicture={canShareFiles ? sharePicture : undefined} />;

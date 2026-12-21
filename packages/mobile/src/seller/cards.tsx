import { CardsList } from '../screens/cards-list';
import { canShareFiles, sharePicture } from './share-in';

export const SellerCardsScreen = () => <CardsList sharePicture={canShareFiles ? sharePicture : undefined} />;

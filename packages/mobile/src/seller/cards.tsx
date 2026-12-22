import { CardsList } from '../screens/cards-list';
import { canShareFiles, sharePicture } from '../share-picture';

export const SellerCardsScreen = () => <CardsList sharePicture={canShareFiles ? sharePicture : undefined} />;

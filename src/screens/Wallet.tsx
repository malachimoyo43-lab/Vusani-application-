import React from 'react';
import { Screen } from '../components/CleanUI.tsx';
import { Withdraw } from '../components/Withdraw.tsx';

export const WalletScreen: React.FC = () => {
  return (
    <Screen title="Wallet" sub="Balance" subdivision="pay">
      <Withdraw />
    </Screen>
  );
};

export default WalletScreen;

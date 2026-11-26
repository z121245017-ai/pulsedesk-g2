import './styles.css';
import { HudController } from './glasses/hudController';
import { mountCompanionApp } from './ui/companionApp';

const root = document.getElementById('app');
if (root) {
  const controller = new HudController();
  mountCompanionApp(root, controller);
  void controller.init();
}

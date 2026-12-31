import { registerRootComponent } from 'expo';
import 'react-native-get-random-values';

import App from './App';
import { configureAwsBackend } from './awsBackend';

configureAwsBackend();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App)
// and sets the environment for this custom native build.
registerRootComponent(App);

import { useSyncExternalStore } from "react";
import { StatusBar, StyleSheet } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Library } from "./library/library.ts";
import { LibraryScreen } from "./library/LibraryScreen.tsx";
import { useImport } from "./library/useImport.ts";
import { Navigation } from "./navigation.ts";
import { ReaderScreen } from "./reading/ReaderScreen.tsx";
import { WHITE } from "./ui/theme.ts";

const library = new Library();
const navigation = new Navigation(library);
const subscribe = (listener: () => void) => navigation.subscribe(listener);
const close = () => navigation.close();

export function App() {
  const screen = useSyncExternalStore(subscribe, () => navigation.screen);
  const files = useImport(library, { onStart: close, onDone: (bookId) => navigation.imported(bookId) });

  return (
    <SafeAreaProvider style={styles.app}>
      <StatusBar hidden />
      <SafeAreaView style={styles.app}>
        {screen.name === "reader"
          ? <ReaderScreen key={screen.visit} book={screen.book} pictures={screen.pictures} library={library} onClose={close} />
          : <LibraryScreen
              library={library}
              message={files.message ?? screen.problem}
              busy={files.busy}
              onAdd={files.pick}
              onOpen={(id) => {
                files.dismiss();
                navigation.open(id);
              }}
            />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ app: { flex: 1, backgroundColor: WHITE } });

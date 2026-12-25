import { useCallback, useState } from "react";
import { StatusBar, StyleSheet } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Library, type LibraryBook } from "./library/library.ts";
import { LibraryScreen } from "./library/LibraryScreen.tsx";
import { useImport } from "./library/useImport.ts";
import { ReaderScreen } from "./reading/ReaderScreen.tsx";
import { WHITE } from "./ui/theme.ts";

type Screen = { name: "library"; problem?: string } | { name: "reader"; opened: LibraryBook };

const library = new Library();

function open(bookId: string): Screen {
  try {
    const opened = library.load(bookId);
    library.openBook = bookId;
    return { name: "reader", opened };
  } catch {
    library.openBook = null;
    return { name: "library", problem: "This book could not be opened. Open its file again to restore it; your place is kept." };
  }
}

/** Starts in the book that was open last, on its page. */
function firstScreen(): Screen {
  const bookId = library.openBook;
  return bookId ? open(bookId) : { name: "library" };
}

export function App() {
  const [screen, setScreen] = useState(firstScreen);
  const close = useCallback(() => {
    library.openBook = null;
    setScreen({ name: "library" });
  }, []);

  const files = useImport(library, {
    onStart: close,
    onDone: (bookId) => setScreen(open(bookId)),
  });

  return (
    <SafeAreaProvider style={styles.app}>
      <StatusBar hidden />
      <SafeAreaView style={styles.app}>
        {screen.name === "reader"
          ? <ReaderScreen {...screen.opened} library={library} onClose={close} />
          : <LibraryScreen
              library={library}
              message={files.message ?? screen.problem}
              busy={files.busy}
              onAdd={files.pick}
              onOpen={(id) => {
                files.dismiss();
                setScreen(open(id));
              }}
            />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ app: { flex: 1, backgroundColor: WHITE } });

# Deploy Home Deck con Docker (Ubuntu 26.04 e TrueNAS SCALE)

Home Deck è completamente autonoma: tutti i dati (stanze, inventari, garanzie, manutenzioni, manutentori) e tutti i file caricati (manuali PDF, immagini, ricevute, planimetrie) vengono salvati nella cartella `/data` del container.

## 1. Test su Ubuntu 26.04

```bash
# Crea la cartella dati con permessi utente container (UID/GID 1000)
mkdir -p ./data/uploads
sudo chown -R 1000:1000 ./data

# Costruisci e avvia il container
docker compose up -d --build

# Verifica stato e healthcheck
docker compose ps
curl http://localhost:3000/api/health
```

L'app sarà disponibile su `http://IP-DEL-SERVER:3000`.

## 2. Produzione su TrueNAS SCALE

1. **Crea il dataset ZFS**: in *Datasets*, crea ad esempio `pool/apps/home-deck/data` con profilo *Apps* o proprietario `UID 1000` / `GID 1000` (utente `apps` se mappato, oppure imposta `user: "568:568"` nel YAML per l'utente nativo TrueNAS `apps`).
2. **Costruisci o importa l'immagine**:
   - Puoi eseguire `docker build -t home-deck:latest .` su Ubuntu, esportare con `docker save home-deck:latest | gzip > home-deck.tar.gz` e importare in TrueNAS, oppure pubblicare l'immagine su un registry privato (es. GHCR).
3. **Installa via YAML** in *Apps → Discover Apps → Custom App → Install via YAML*, usando il file `truenas-scale-compose.yaml` e sostituendo `/mnt/pool/apps/home-deck/data` con il percorso reale del tuo dataset.
4. **Backup consigliato**: attiva uno *Periodic Snapshot Task* giornaliero sul dataset ZFS `pool/apps/home-deck/data`. In alternativa, usa la funzione **Esporta backup JSON** dalla sezione *Docker e backup*.

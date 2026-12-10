package db

import "time"

func (s *Store) KeepAssetsAlive(hashes []string) error {
	if len(hashes) == 0 {
		return nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := nowISO()
	for _, hash := range hashes {
		if _, err := tx.Exec("UPDATE assets SET last_seen_at = ? WHERE hash = ?", now, hash); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) PruneAssetsBefore(cutoff time.Time, remove func(string) error) (int, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	rows, err := tx.Query(`SELECT a.hash FROM assets a WHERE a.last_seen_at < ?
		AND NOT EXISTS (SELECT 1 FROM source_assets r WHERE r.asset_hash = a.hash)
		AND NOT EXISTS (SELECT 1 FROM project_assets r WHERE r.asset_hash = a.hash)
		AND NOT EXISTS (SELECT 1 FROM project_version_assets r WHERE r.asset_hash = a.hash)`, cutoff.UTC().Format(time.RFC3339))
	if err != nil {
		return 0, err
	}
	var hashes []string
	for rows.Next() {
		var hash string
		if err := rows.Scan(&hash); err != nil {
			rows.Close()
			return 0, err
		}
		hashes = append(hashes, hash)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, hash := range hashes {
		if err := remove(hash); err != nil {
			return 0, err
		}
		if _, err := tx.Exec("DELETE FROM assets WHERE hash = ?", hash); err != nil {
			return 0, err
		}
	}
	return len(hashes), tx.Commit()
}

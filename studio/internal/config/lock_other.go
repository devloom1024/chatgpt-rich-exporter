//go:build !unix

package config

import "errors"

var ErrAlreadyRunning = errors.New("another studio instance is already running for this data directory")

type InstanceLock struct{}

func AcquireInstanceLock(_ string) (*InstanceLock, error) {
	return &InstanceLock{}, nil
}

func (l *InstanceLock) Release() {}
